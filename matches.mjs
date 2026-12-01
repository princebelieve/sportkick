export function matchService({ transaction, record, balance, mode, passColumn, HttpError }) {
  async function lockPlayers(db, ids) {
    await db.query('SELECT id FROM players WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE', [ids]);
  }

  function view(room, playerId) {
    const side = room.home === playerId ? 'home' : room.away === playerId ? 'away' : null;
    if (!side) return { id: room.id, stake: room.stake, status: room.status, side: null };
    const opponent = side === 'home' ? 'away' : 'home';
    return {
      id: room.id, stake: room.stake, status: room.status, side,
      kicks: room.kicks, ownPick: room.picks[side] ?? null,
      opponentReady: room.picks[opponent] !== undefined, winner: room.winner,
    };
  }

  return async function match(action, player, body) {
    if (action === 'create') {
      const { id, stake } = body;
      if (typeof id !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id) ||
          ![0, 10000, 50000, 100000].includes(stake)) throw new HttpError(400, 'Choose a valid stake.');
      return transaction(async db => {
        const { rows: [current] } = await db.query('SELECT * FROM players WHERE id=$1 FOR UPDATE', [player.id]);
        const existing = await db.query('SELECT * FROM matches WHERE id=$1 AND mode=$2 AND home=$3', [id, mode, player.id]);
        if (existing.rowCount) return view(existing.rows[0], player.id);
        if (stake && (!current[passColumn] || current[passColumn] < new Date())) {
          throw new HttpError(409, 'An active 24-hour pass is needed to start a staked match.');
        }
        if (stake > await balance(db, player.id)) throw new HttpError(409, 'Deposit enough to cover your stake.');
        const { rows: [room] } = await db.query(
          'INSERT INTO matches (id,mode,stake,home) VALUES ($1,$2,$3,$4) RETURNING *', [id, mode, stake, player.id]
        );
        if (stake) await record(db, 'stake-home-' + id, player.id, 'match_stake', -stake);
        return view(room, player.id);
      });
    }

    const { id } = body;
    if (typeof id !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) {
      throw new HttpError(400, 'Invalid match link.');
    }
    return transaction(async db => {
      const { rows: [room] } = await db.query('SELECT * FROM matches WHERE id=$1 AND mode=$2 FOR UPDATE', [id, mode]);
      if (!room) throw new HttpError(404, 'Match not found.');
      const current = view(room, player.id);
      if (action === 'view') return current;
      if (action === 'join' && current.side) return current;
      if (action === 'join') {
        if (room.status !== 'waiting' || body.stake !== room.stake) throw new HttpError(409, 'This challenge is unavailable or its stake differs.');
        await lockPlayers(db, [player.id]);
        if (room.stake > await balance(db, player.id)) throw new HttpError(409, 'Deposit enough to cover your stake.');
        if (room.stake) await record(db, 'stake-away-' + id, player.id, 'match_stake', -room.stake);
        await db.query("UPDATE matches SET away=$2,status='active' WHERE id=$1", [id, player.id]);
        return view({ ...room, away: player.id, status: 'active' }, player.id);
      }
      if (action === 'cancel' && room.status === 'waiting' && current.side === 'home') {
        await lockPlayers(db, [player.id]);
        if (room.stake) await record(db, 'cancel-' + id, player.id, 'stake_return', room.stake);
        await db.query("UPDATE matches SET status='cancelled' WHERE id=$1", [id]);
        return view({ ...room, status: 'cancelled' }, player.id);
      }
      if (action !== 'pick' || !current.side || room.status !== 'active') throw new HttpError(409, 'This match is not accepting picks.');
      if (!Number.isInteger(body.spot) || body.spot < 0 || body.spot > 5) throw new HttpError(400, 'Pick a goal zone.');
      if (body.kick !== room.kicks.length || room.picks[current.side] !== undefined) return current;
      const picks = { ...room.picks, [current.side]: body.spot };
      const kicks = room.kicks.slice();
      let storedPicks = picks;
      let winner = null;
      let status = room.status;
      if (picks.home !== undefined && picks.away !== undefined) {
        const shooter = kicks.length % 2 ? 'away' : 'home';
        kicks.push({ shooter, goal: picks.home !== picks.away });
        storedPicks = {};
      }
      if (kicks.length === 10) {
        const home = kicks.filter(k => k.shooter === 'home' && k.goal).length;
        const away = kicks.filter(k => k.shooter === 'away' && k.goal).length;
        winner = home === away ? 'draw' : home > away ? 'home' : 'away';
        status = 'finished';
        if (room.stake) {
          await lockPlayers(db, [room.home, room.away]);
          if (winner === 'draw') {
            await record(db, 'draw-home-' + id, room.home, 'stake_return', room.stake);
            await record(db, 'draw-away-' + id, room.away, 'stake_return', room.stake);
          } else {
            await record(db, 'win-' + id, room[winner], 'match_win', room.stake * 2);
          }
        }
      }
      await db.query('UPDATE matches SET picks=$2,kicks=$3,status=$4,winner=$5 WHERE id=$1',
        [id, JSON.stringify(storedPicks), JSON.stringify(kicks), status, winner]);
      return view({ ...room, picks: storedPicks, kicks, status, winner }, player.id);
    });
  };
}
