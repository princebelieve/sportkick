import { goalBounds, shotBounds, placementBounds, inside, goalZone, kickOutcome, simulateKick, kickTimeline, kickArrival } from './frontend/public/kick-geometry.mjs';

export function matchService({ store, transaction, record, balance, lockPlayers, mode, passColumn, HttpError, now = Date.now }) {

  const techniques = {
    open: ['Driven shot', 'Curling finish', 'Chip the keeper'],
    corner: ['Near-post cross', 'Far-post cross', 'Short corner'],
    'free-kick': ['Bend over the wall', 'Low drive', 'Power strike'],
    penalty: ['Side-foot placement', 'Power penalty', 'Panenka'],
  };
  const keeperPlans = new Set(['hold', 'read', 'rush']);

  async function requirePass(db, playerId, stake) {
    if (!stake) return;
    const player = await db.collection('players').findOne({ _id: playerId }, db.options);
    if (!player?.[passColumn] || player[passColumn] <= new Date()) {
      throw new HttpError(409, 'Buy a 24-hour board pass before staking money.');
    }
  }

  function view(room, playerId) {
    const side = room.home === playerId ? 'home' : room.away === playerId ? 'away' : null;
    if (!side) return { id: room._id, stake: room.stake, status: room.status, side: null };
    const opponent = side === 'home' ? 'away' : 'home';
    const live = room.liveShot;
    const time = now();
    return {
      id: room._id, stake: room.stake, status: room.status, side,
      kicks: room.kicks, ownPick: room.picks[side] ?? null,
      opponentReady: room.picks[opponent] !== undefined, winner: room.winner,
      ...(live && { liveKick: { startsAt: live.startsAt, serverNow: time, shooter: live.shooter,
        ball: live.shot.ball, diveLocked: Boolean(live.keeper),
        ...(side === live.shooter || time >= live.startsAt + kickTimeline.duration * kickTimeline.contact ? { aim: live.shot.aim, shotSpeed: live.shot.speed } : {}),
        ...(live.keeper && (side !== live.shooter || time >= live.startsAt + kickTimeline.duration * kickTimeline.contact) ? { visibleDive: live.keeper } : {}),
      } }),
    };
  }

  return async function match(action, player, body) {
    if (action === 'create') {
      const { id, stake } = body;
      if (typeof id !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id) ||
          ![0, 10000, 50000, 100000].includes(stake)) throw new HttpError(400, 'Choose a valid stake.');
      return transaction(async db => {
        await lockPlayers(db, [player.id]);
        const existing = await db.collection('matches').findOne({ _id: id, mode, home: player.id }, db.options);
        if (existing) return view(existing, player.id);
        await requirePass(db, player.id, stake);
        if (stake > await balance(db, player.id)) throw new HttpError(409, 'Deposit enough to cover your stake.');
        const room = { _id: id, mode, stake, home: player.id, status: 'waiting', picks: {}, kicks: [], winner: null, timedKicks: true };
        await db.collection('matches').insertOne(room, db.options);
        if (stake) await record(db, 'stake-home-' + id, player.id, 'match_stake', -stake);
        return view(room, player.id);
      });
    }

    const { id } = body;
    if (typeof id !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) {
      throw new HttpError(400, 'Invalid match link.');
    }
    const filter = { _id: id, mode };
    if (action === 'view') {
      const room = await store.collection('matches').findOne(filter);
      if (!room) throw new HttpError(404, 'Match not found.');
      const arrivalAt = room.liveShot && room.liveShot.startsAt + kickTimeline.duration * kickArrival(room.liveShot.shot.aim, room.liveShot.shot.speed);
      if (!arrivalAt || now() < arrivalAt || !view(room, player.id).side) return view(room, player.id);
    }
    return transaction(async db => {
      const room = await db.collection('matches').findOne(filter, db.options);
      if (!room) throw new HttpError(404, 'Match not found.');
      const current = view(room, player.id);
      if (action === 'join' && current.side) return current;
      if (action === 'join') {
        if (room.status !== 'waiting' || body.stake !== room.stake) throw new HttpError(409, 'This challenge is unavailable or its stake differs.');
        await lockPlayers(db, [player.id]);
        await requirePass(db, player.id, room.stake);
        if (room.stake > await balance(db, player.id)) throw new HttpError(409, 'Deposit enough to cover your stake.');
        if (room.stake) await record(db, 'stake-away-' + id, player.id, 'match_stake', -room.stake);
        await db.collection('matches').updateOne(filter, { $set: { away: player.id, status: 'active' } }, db.options);
        return view({ ...room, away: player.id, status: 'active' }, player.id);
      }
      if (action === 'cancel' && room.status === 'waiting' && current.side === 'home') {
        await lockPlayers(db, [player.id]);
        if (room.stake) await record(db, 'cancel-' + id, player.id, 'stake_return', room.stake);
        await db.collection('matches').updateOne(filter, { $set: { status: 'cancelled' } }, db.options);
        return view({ ...room, status: 'cancelled' }, player.id);
      }
      if (room.liveShot && current.side && now() >= room.liveShot.startsAt + kickTimeline.duration * kickArrival(room.liveShot.shot.aim, room.liveShot.shot.speed)) {
        return completeTimedKick(db, filter, room, player.id);
      }
      if (action === 'view') return current;
      if (action !== 'pick' || !current.side || room.status !== 'active') throw new HttpError(409, 'This match is not accepting picks.');
      if (!Number.isInteger(body.spot) || body.spot < 0 || body.spot > 5) throw new HttpError(400, 'Pick a goal zone.');
      if (body.kick !== room.kicks.length || room.picks[current.side] !== undefined) return current;
      const shooter = room.kicks.length % 2 ? 'away' : 'home';
      const { speed } = body;
      if (speed !== undefined && (!body.aim || ![.9, 1, 1.2].includes(speed))) {
        throw new HttpError(400, 'Choose a valid action speed.');
      }
      let pick;
      if (current.side === shooter) {
        const event = body.event ?? 'open';
        const technique = body.technique ?? techniques[event]?.[0];
        if (!techniques[event]?.includes(technique)) throw new HttpError(400, 'Choose a valid football action.');
        const { aim, ball } = body;
        if (aim !== undefined || ball !== undefined) {
          if (!inside(aim, shotBounds) || !inside(ball, placementBounds) || goalZone(aim) !== body.spot) {
            throw new HttpError(400, 'Choose a position on the pitch and an aim point.');
          }
        }
        pick = { spot: body.spot, event, technique, ...(aim && {
          aim: { x: aim.x, y: aim.y }, ball: { x: ball.x, y: ball.y },
        }) };
      } else {
        const keeperPlan = body.keeperPlan ?? 'hold';
        if (!keeperPlans.has(keeperPlan)) throw new HttpError(400, 'Choose a valid goalkeeper action.');
        const { aim, force } = body;
        if (force !== undefined && (!aim || !Number.isFinite(force) || force < .4 || force > 1)) {
          throw new HttpError(400, "Choose a valid dive force.");
        }
        if (aim !== undefined && (!inside(aim, goalBounds) || goalZone(aim) !== body.spot)) {
          throw new HttpError(400, 'Choose where the goalkeeper should dive.');
        }
        pick = { spot: body.spot, keeperPlan, ...(aim && { aim: { x: aim.x, y: aim.y } }), ...(force !== undefined && { force }) };
      }
      if (speed !== undefined) pick.speed = speed;
      if (room.liveShot) {
        if (current.side === shooter || room.liveShot.keeper) return current;
        if (!pick.aim) throw new HttpError(400, 'Aim the dive before submitting.');
        const liveShot = { ...room.liveShot, keeper: {
          ...pick, diveAt: Math.max(0, (now() - room.liveShot.startsAt) / kickTimeline.duration),
        } };
        await db.collection('matches').updateOne(filter, { $set: { liveShot } }, db.options);
        return view({ ...room, liveShot }, player.id);
      }
      if (room.timedKicks || (!Object.keys(room.picks).length && pick.aim)) {
        if (current.side !== shooter) throw new HttpError(409, 'Wait for the shooter to start the kick.');
        if (!pick.aim || !pick.ball) throw new HttpError(400, 'Reload the game to use timed shooting.');
        const liveShot = { shooter, shot: pick, startsAt: now() + 450 };
        await db.collection('matches').updateOne(filter, { $set: { liveShot } }, db.options);
        return view({ ...room, liveShot }, player.id);
      }
      const picks = { ...room.picks, [current.side]: pick };
      const kicks = room.kicks.slice();
      let storedPicks = picks;
      if (picks.home !== undefined && picks.away !== undefined) {
        const rawShot = picks[shooter];
        const keeperSide = shooter === 'home' ? 'away' : 'home';
        const rawKeeper = picks[keeperSide];
        const shot = typeof rawShot === 'number' ? { spot: rawShot, event: 'open', technique: 'Driven shot' } : rawShot;
        const keeper = typeof rawKeeper === 'number' ? { spot: rawKeeper, keeperPlan: 'hold' } : rawKeeper;
        const outcome = kickOutcome(shot, keeper);
        kicks.push({
          shooter,
          goal: outcome === 'goal',
          outcome,
          event: shot.event ?? 'open',
          technique: shot.technique ?? 'Driven shot',
          keeperPlan: keeper.keeperPlan ?? 'hold',
          shotZone: shot.spot,
          diveZone: keeper.spot,
          ...(shot.aim && { aim: shot.aim, ball: shot.ball }),
          ...(keeper.aim && { diveAim: keeper.aim }),
        });
        storedPicks = {};
      }
      return saveKicks(db, filter, room, kicks, storedPicks, player.id);
    });
  };

  async function completeTimedKick(db, filter, room, playerId) {
    const { shooter, shot, keeper, startsAt } = room.liveShot;
    const dive = keeper ?? { spot: 4 };
    const result = simulateKick(shot, dive);
    const kicks = [...room.kicks, {
      ...result, shooter, goal: result.outcome === 'goal', shotZone: shot.spot,
      diveZone: dive.spot, aim: shot.aim, ball: shot.ball,
      ...(shot.speed !== undefined && { shotSpeed: shot.speed }),
      ...(dive.speed !== undefined && { diveSpeed: dive.speed }),
      ...(dive.aim && { diveAim: dive.aim }),
      ...(dive.diveAt !== undefined && { diveAt: dive.diveAt }),
      ...(dive.force !== undefined && { diveForce: dive.force }), startsAt,
    }];
    return saveKicks(db, filter, room, kicks, {}, playerId);
  }

  async function saveKicks(db, filter, room, kicks, picks, playerId) {
    let winner = null;
    let status = room.status;
    if (kicks.length === 10) {
      const home = kicks.filter(k => k.shooter === 'home' && k.goal).length;
      const away = kicks.filter(k => k.shooter === 'away' && k.goal).length;
      winner = home === away ? 'draw' : home > away ? 'home' : 'away';
      status = 'finished';
      if (room.stake) {
        await lockPlayers(db, [room.home, room.away]);
        if (winner === 'draw') {
          await record(db, 'draw-home-' + room._id, room.home, 'stake_return', room.stake);
          await record(db, 'draw-away-' + room._id, room.away, 'stake_return', room.stake);
        } else {
          await record(db, 'win-' + room._id, room[winner], 'match_win', room.stake * 2);
        }
      }
    }
    const update = { picks, kicks, status, winner, liveShot: null };
    await db.collection('matches').updateOne(filter, { $set: update }, db.options);
    return view({ ...room, ...update }, playerId);
  }
}
