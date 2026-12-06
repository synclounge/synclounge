/* eslint-disable import/no-extraneous-dependencies, no-await-in-loop, no-restricted-syntax */
// socket.io-client is intentionally supplied by the root application package.
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { test, before, after } = require('node:test');
const { io } = require('socket.io-client');

const port = 18000 + Math.floor(Math.random() * 1000);
const serverUrl = `http://127.0.0.1:${port}`;
let server;

const waitForEvent = (emitter, eventName, timeout = 3000) => Promise.race([
  once(emitter, eventName).then(([value]) => value),
  new Promise((resolve, reject) => {
    setTimeout(() => reject(new Error(`Timed out waiting for ${eventName}`)), timeout);
  }),
]);

const waitForHealth = async () => {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${serverUrl}/health`);
      if (response.ok) {
        return response.json();
      }
    } catch (error) {
      // The child may still be starting.
    }
    await new Promise((resolve) => { setTimeout(resolve, 50); });
  }
  throw new Error('Server did not become healthy');
};

const connect = async () => {
  const socket = io(serverUrl, { autoConnect: false, transports: ['websocket'] });
  const ping = waitForEvent(socket, 'slPing');
  socket.connect();
  socket.emit('slPong', await ping);
  return socket;
};

const validState = {
  state: 'stopped', time: 0, duration: 0, playbackRate: 0,
};

const join = async (socket, roomId) => {
  const result = waitForEvent(socket, 'joinResult');
  socket.emit('join', { roomId, ...validState, media: null });
  const joined = await result;
  assert.equal(joined.success, true);
  return joined;
};

const assertHealthy = async () => {
  assert.equal(server.exitCode, null, 'server child process exited');
  assert.deepEqual(await waitForHealth(), { load: 'low' });
};

before(async () => {
  server = spawn(process.execPath, ['dist/index.js'], {
    cwd: new URL('..', `file://${__filename}`).pathname,
    env: { ...process.env, PORT: String(port), BASE_URL: '/' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await waitForHealth();
});

after(async () => {
  if (server.exitCode === null) {
    server.kill('SIGTERM');
    await once(server, 'exit');
  }
});

test('malformed pre-room joins cannot terminate the server', async () => {
  const payloads = [undefined, null, 'room', 1, [], {}, { roomId: 'room' }, {
    roomId: 42, ...validState,
  }, { roomId: 'room', ...validState, duration: '0' }];

  for (const payload of payloads) {
    const socket = await connect();
    if (payload === undefined) socket.emit('join');
    else socket.emit('join', payload);
    await waitForEvent(socket, 'disconnect');
    await assertHealthy();
  }
});

test('malformed participant playback events are ignored and the server stays healthy', async () => {
  const socket = await connect();
  await join(socket, 'malformed-playback');
  const malformed = [undefined, null, 'state', 1, [], {}, { state: 'playing' }, {
    ...validState, time: '0',
  }];

  for (const eventName of ['playerStateUpdate', 'mediaUpdate']) {
    for (const payload of malformed) {
      if (payload === undefined) socket.emit(eventName);
      else socket.emit(eventName, payload);
    }
  }
  socket.emit('mediaUpdate', { ...validState, media: [], userInitiated: false });
  socket.emit('mediaUpdate', { ...validState, media: null, userInitiated: 'yes' });

  await new Promise((resolve) => { setTimeout(resolve, 100); });
  assert.equal(socket.connected, true);
  await assertHealthy();
  socket.disconnect();
});

test('legitimate joins and playback updates still propagate', async () => {
  const sender = await connect();
  const receiver = await connect();
  await join(sender, 'positive-path');
  await join(receiver, 'positive-path');

  const playerUpdate = waitForEvent(receiver, 'playerStateUpdate');
  sender.emit('playerStateUpdate', {
    state: 'paused', time: 1250, duration: 0, playbackRate: 0,
  });
  assert.equal((await playerUpdate).time, 1250);

  const mediaUpdate = waitForEvent(receiver, 'mediaUpdate');
  sender.emit('mediaUpdate', {
    state: 'stopped',
    time: 0,
    duration: 0,
    playbackRate: 0,
    media: null,
    userInitiated: false,
  });
  assert.equal((await mediaUpdate).media, null);

  await assertHealthy();
  sender.disconnect();
  receiver.disconnect();
});

test('malformed nominations and ballots are rejected and valid poll actions still work', async (t) => {
  const roomId = 'nomination-and-vote-validation';
  const socket = await connect();
  t.after(() => socket.disconnect());
  const initial = await join(socket, roomId);
  const observer = await connect();
  t.after(() => observer.disconnect());
  await join(observer, roomId);

  const assertStateUnchanged = async (expectedState) => {
    // The chat relay confirms preceding events from this socket were handled.
    const marker = waitForEvent(observer, 'newMessage');
    socket.emit('sendMessage', 'State check');
    await marker;
    assert.deepEqual((await join(observer, roomId)).movieNight, expectedState);
    assert.equal(socket.connected, true, 'sender stays connected');
    assert.equal(observer.connected, true, 'observer stays connected');
    await assertHealthy();
  };

  const changeState = (eventName, data) => {
    const state = waitForEvent(socket, 'movieNightState');
    socket.emit(eventName, data);
    return state;
  };

  socket.emit('movieNightAddNomination', { title: 'Bad year', year: [2026] });
  socket.emit('movieNightAddNomination', { title: 'Bad duration', duration: { seconds: 60 } });
  await assertStateUnchanged(initial.movieNight);
  const first = await changeState('movieNightAddNomination', {
    title: 'First pick', year: '2026', duration: 60000,
  });
  assert.deepEqual(first.nominations, [{
    id: 1, source: 'manual', title: 'First pick', year: 2026, duration: 60000,
  }]);

  socket.emit('movieNightRemoveNomination', [1]);
  const second = await changeState('movieNightAddNomination', { title: 'Second pick' });
  assert.equal(second.nominations.length, 2);
  await changeState('movieNightAddNomination', { title: 'Third pick' });

  const opened = await changeState('movieNightStartApprovalPollFromNominations');
  const [firstPick, secondPick] = opened.activePoll.candidates;
  assert.deepEqual([firstPick.title, secondPick.title], ['First pick', 'Second pick']);

  socket.emit('movieNightSetPollApproval', { candidateId: [firstPick.id], approved: true });
  socket.emit('movieNightSetPollApproval', { candidateId: { id: firstPick.id }, approved: true });
  socket.emit('movieNightSetPollApproval', { candidateId: firstPick.id, approved: [] });
  await assertStateUnchanged(opened);
  const voted = await changeState('movieNightSetPollApproval', {
    candidateId: String(secondPick.id), approved: true,
  });
  assert.deepEqual(voted.activePoll.votesBySocketId, { [socket.id]: [secondPick.id] });

  const revoked = await changeState('movieNightSetPollApproval', {
    candidateId: secondPick.id, approved: false,
  });
  assert.deepEqual(revoked.activePoll.votesBySocketId, {});

  const closed = await changeState('movieNightClosePoll');
  assert.equal(closed.activePoll.status, 'closed');
  socket.emit('movieNightStartPollRunoff', { limit: [2] });
  const runoff = await changeState('movieNightStartPollRunoff', { limit: '3' });
  assert.equal(runoff.activePoll.source, 'runoff');
  assert.equal(runoff.activePoll.candidates.length, 3);
  await assertHealthy();
});

const changePollState = (sender, observer, eventName, data) => {
  const state = waitForEvent(observer, 'movieNightState');
  sender.emit(eventName, data);
  return state;
};

const setupApprovalPoll = async (t, roomId) => {
  const connectToRoom = async () => {
    const socket = await connect();
    t.after(() => socket.disconnect());
    await join(socket, roomId);
    return socket;
  };

  const host = await connectToRoom();
  const voter = await connectToRoom();
  const otherVoter = await connectToRoom();

  for (const title of ['First pick', 'Second pick', 'Third pick']) {
    await changePollState(host, host, 'movieNightAddNomination', { title });
  }
  const opened = await changePollState(host, host, 'movieNightStartApprovalPollFromNominations');
  const [first, second, third] = opened.activePoll.candidates;
  const approve = (socket, candidate) => changePollState(socket, host, 'movieNightSetPollApproval', {
    candidateId: candidate.id, approved: true,
  });
  await approve(otherVoter, second);
  const voted = await approve(voter, third);
  // The chat marker arrives after the earlier poll broadcasts on this socket.
  const ready = waitForEvent(otherVoter, 'newMessage');
  host.emit('sendMessage', 'Ballots are ready');
  await ready;
  assert.deepEqual(voted.activePoll.votesBySocketId, {
    [otherVoter.id]: [second.id],
    [voter.id]: [third.id],
  });

  return {
    host, voter, otherVoter, connectToRoom, approve, first, second, third, voted,
  };
};

for (const departure of ['disconnect', 'room switch', 'kick']) {
  test(`an open ballot is removed and broadcast after ${departure}`, async (t) => {
    const {
      host, voter, otherVoter, connectToRoom, approve, second, third, voted,
    } = await setupApprovalPoll(t, `open-ballot-${departure}`);
    const oldId = voter.id;
    const hostUpdate = waitForEvent(host, 'movieNightState');
    const otherVoterUpdate = waitForEvent(otherVoter, 'movieNightState');

    if (departure === 'disconnect') {
      voter.disconnect();
    } else if (departure === 'room switch') {
      const newRoom = await join(voter, 'ballot-switch-destination');
      assert.equal(newRoom.movieNight.activePoll, null);
    } else {
      const kicked = waitForEvent(voter, 'kicked');
      const disconnected = waitForEvent(voter, 'disconnect');
      host.emit('kick', oldId);
      await kicked;
      await disconnected;
    }

    const expected = {
      ...voted,
      activePoll: { ...voted.activePoll, votesBySocketId: { [otherVoter.id]: [second.id] } },
    };
    assert.deepEqual(await Promise.all([hostUpdate, otherVoterUpdate]), [expected, expected]);

    if (departure === 'disconnect') {
      const reconnected = await connectToRoom();
      assert.notEqual(reconnected.id, oldId);
      const revoted = await approve(reconnected, third);
      assert.deepEqual(revoted.activePoll.votesBySocketId, {
        [otherVoter.id]: [second.id],
        [reconnected.id]: [third.id],
      });
    }
  });
}

test('departures preserve closed ballots and their runoff ranking', async (t) => {
  const {
    host, voter, otherVoter, approve, first, third,
  } = await setupApprovalPoll(t, 'closed-ballot-departure');
  await approve(host, first);
  await approve(otherVoter, third);
  const closed = await changePollState(host, host, 'movieNightClosePoll');
  assert.equal(closed.activePoll.status, 'closed');

  const left = waitForEvent(host, 'userLeft');
  voter.disconnect();
  await left;
  const observer = await connect();
  t.after(() => observer.disconnect());
  // A fresh join receives the authoritative closed result after the departure.
  assert.deepEqual((await join(observer, 'closed-ballot-departure')).movieNight, closed);

  const runoff = await changePollState(host, observer, 'movieNightStartPollRunoff', { limit: 2 });
  assert.equal(runoff.activePoll.sourcePollId, closed.activePoll.id);
  assert.deepEqual(runoff.activePoll.candidates.map(({ id }) => id), [third.id, first.id]);
  assert.deepEqual(runoff.activePoll.votesBySocketId, {});
  assert.deepEqual(runoff.nominations, closed.nominations);
});
