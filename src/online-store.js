import { GameStore } from './game-state.js';

/** Server state only. Local practice saves are never uploaded or imported. */
export class OnlineStore {
  constructor() {
    this.state = new GameStore(null).getState();
    this.listeners = new Set(); this.account = null; this.authenticated = false;
    this.loading = true; this.version = -1; this.persistenceAvailable = false;
    this.currentRoom = null; this.error = null;
  }
  getState() { return structuredClone(this.state); }
  subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit() { for (const fn of this.listeners) fn(this.getState()); }
  apply(data) {
    if (Number.isSafeInteger(data.version) && data.version < this.version) return;
    if (data.account) this.account = { ...this.account, ...data.account };
    if (data.state) this.state = structuredClone(data.state);
    if (Number.isSafeInteger(data.version)) this.version = data.version;
    if (data.currentRoom !== undefined) this.currentRoom = data.currentRoom;
    if (data.chainItems !== undefined) this.chainItems = data.chainItems;
    if (data.nftItems !== undefined) this.nftItems = data.nftItems;
  }
  async request(path, { method = 'GET', body, retry = false } = {}) {
    const attempt = async () => {
      const response = await fetch(path, {
        method, credentials: 'same-origin',
        headers: body === undefined ? { Accept: 'application/json' } : { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(15000),
      });
      let data;
      try { data = await response.json(); } catch { throw new Error('The realm server returned an unreadable response.'); }
      if (!response.ok) {
        const error = new Error(data.message || data.error || `Realm request failed (${response.status}).`);
        error.status = response.status; error.details = data;
        throw error;
      }
      return data;
    };
    try { return await attempt(); }
    catch (error) {
      // The same idempotency key is retained. Never retry an unauthorised or rejected action.
      if (retry && (!error.status || error.status >= 500)) return attempt();
      throw error;
    }
  }
  async load() {
    this.loading = true;
    try {
      const data = await this.request('/api/me');
      this.authenticated = data.authenticated !== false; this.apply(data);
      this.persistenceAvailable = true; this.error = null;
    } catch (error) {
      this.error = error.status === 401 ? null : error.message;
      this.authenticated = false; this.persistenceAvailable = false;
    } finally { this.loading = false; this.emit(); }
  }
  async action(type, payload = {}) {
    if (!this.authenticated) return { ok: false, message: 'Sign in to your realm account first.' };
    const requestId = crypto.randomUUID();
    try {
      const data = await this.request('/api/action', { method: 'POST', body: { type, payload, requestId }, retry: true });
      this.apply(data); this.error = null; this.emit();
      return { ok: data.ok !== false, message: data.message || 'Your progress is saved.' };
    } catch (error) { return { ok: false, message: error.message }; }
  }
  async rename(name) {
    const data = await this.request('/api/account', { method: 'POST', body: { name } });
    this.apply(data); this.emit(); return data;
  }
  async joinRoom(roomCode = '') {
    const data = await this.request('/api/rooms/join', { method: 'POST', body: { roomCode } });
    this.apply(data); this.emit();
    return new RealmConnection(this, data);
  }
}

export class RealmConnection {
  constructor(store, initial) {
    this.store = store; this.listeners = new Set(); this.closed = false;
    this.playerId = initial.playerId || initial.account?.id || store.account?.id;
    this.snapshot = initial.snapshot || initial.room || initial;
    this.code = this.snapshot.code; this.seq = this.snapshot.players?.find(p => p.id === this.playerId)?.seq || 0;
    this.connection = 'connected'; this.inFlight = false; this.pollInFlight = false; this.lastInputSuccess = 0;
    this.timer = setInterval(() => this.poll(), 700);
  }
  subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(value) { for (const fn of this.listeners) fn(value); }
  accept(data) {
    if (this.closed) return;
    const next = data.snapshot || data.room || data;
    if (next.code && (!this.snapshot || next.revision >= this.snapshot.revision)) {
      this.snapshot = next; this.emit(next);
    }
    this.store.apply(data); this.store.emit();
    if (this.connection !== 'connected') { this.connection = 'connected'; this.emit({ connection: 'connected' }); }
  }
  async poll() {
    if (this.closed || this.inFlight || this.pollInFlight || document.hidden || (this.connection === 'connected' && Date.now() - this.lastInputSuccess < 1500)) return;
    this.pollInFlight = true;
    try { this.accept(await this.store.request(`/api/rooms/${encodeURIComponent(this.code)}`)); }
    catch (error) { if (!this.closed) { this.connection = 'reconnecting'; this.emit({ connection: 'reconnecting', message: error.message }); } }
    finally { this.pollInFlight = false; }
  }
  async sendInput(input) {
    if (this.closed) throw new Error('The expedition has ended.');
    this.inFlight = true;
    const seq = Math.max(this.seq + 1, Number.isSafeInteger(input.seq) ? input.seq : 0); this.seq = seq;
    try {
      const data = await this.store.request(`/api/rooms/${encodeURIComponent(this.code)}/input`, { method: 'POST', body: { seq, move: input.move, action: input.action || null } });
      this.lastInputSuccess = Date.now(); this.accept(data); return this.snapshot;
    } catch (error) {
      this.connection = 'reconnecting'; this.emit({ connection: 'reconnecting', message: error.message }); throw error;
    } finally { this.inFlight = false; }
  }
  async leave() {
    if (this.closed) return;
    this.closed = true; clearInterval(this.timer); this.listeners.clear();
    try {
      const data = await this.store.request(`/api/rooms/${encodeURIComponent(this.code)}/leave`, { method: 'POST', body: {} });
      this.store.apply(data);
    } finally { await this.store.load(); }
  }
}
