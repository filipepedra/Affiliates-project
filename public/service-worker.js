!(function () {
  "use strict";
  let e, t, a, s, n, i, r;
  let o = {
      googleAnalytics: "googleAnalytics",
      precache: "precache-v2",
      prefix: "serwist",
      runtime: "runtime",
      suffix: "undefined" != typeof registration ? registration.scope : "",
    },
    c = (e) =>
      [o.prefix, e, o.suffix].filter((e) => e && e.length > 0).join("-"),
    l = (e) => {
      for (let t of Object.keys(o)) e(t);
    },
    h = (e) => {
      l((t) => {
        let a = e[t];
        "string" == typeof a && (o[t] = a);
      });
    },
    u = (e) => e || c(o.googleAnalytics),
    d = (e) => e || c(o.precache),
    f = (e) => e || c(o.runtime),
    p = (e, ...t) => {
      let a = e;
      return t.length > 0 && (a += ` :: ${JSON.stringify(t)}`), a;
    };
  class w extends Error {
    details;
    constructor(e, t) {
      super(p(e, t)), (this.name = e), (this.details = t);
    }
  }
  let y = new Set();
  class g {
    promise;
    resolve;
    reject;
    constructor() {
      this.promise = new Promise((e, t) => {
        (this.resolve = e), (this.reject = t);
      });
    }
  }
  function m(e, t) {
    let a = new URL(e);
    for (let e of t) a.searchParams.delete(e);
    return a.href;
  }
  async function _(e, t, a, s) {
    let n = m(t.url, a);
    if (t.url === n) return e.match(t, s);
    let i = { ...s, ignoreSearch: !0 };
    for (let r of await e.keys(t, i))
      if (n === m(r.url, a)) return e.match(r, s);
  }
  function b(e) {
    e.then(() => {});
  }
  async function v() {
    for (let e of y) await e();
  }
  let R = (e) =>
    new URL(String(e), location.href).href.replace(
      RegExp(`^${location.origin}`),
      "",
    );
  function E(e) {
    return new Promise((t) => setTimeout(t, e));
  }
  async function q(e) {
    let t;
    if (!e) return;
    let a = await self.clients.matchAll({ type: "window" }),
      s = new Set(a.map((e) => e.id)),
      n = performance.now();
    for (
      ;
      performance.now() - n < 2e3 &&
      !(t = (a = await self.clients.matchAll({ type: "window" })).find((t) =>
        e ? t.id === e : !s.has(t.id),
      ));

    )
      await E(100);
    return t;
  }
  function C(e, t) {
    let a = t();
    return e.waitUntil(a), a;
  }
  function D(e) {
    return "string" == typeof e ? new Request(e) : e;
  }
  class S {
    request;
    url;
    event;
    params;
    _cacheKeys = {};
    _strategy;
    _extendLifetimePromises;
    _handlerDeferred;
    _plugins;
    _pluginStateMap;
    constructor(e, t) {
      for (let a of (Object.assign(this, t),
      (this.event = t.event),
      (this._strategy = e),
      (this._handlerDeferred = new g()),
      (this._extendLifetimePromises = []),
      (this._plugins = [...e.plugins]),
      (this._pluginStateMap = new Map()),
      this._plugins))
        this._pluginStateMap.set(a, {});
      this.event.waitUntil(this._handlerDeferred.promise);
    }
    async fetch(e) {
      let { event: t } = this,
        a = D(e);
      if (
        "navigate" === a.mode &&
        t instanceof FetchEvent &&
        t.preloadResponse
      ) {
        let e = await t.preloadResponse;
        if (e) return e;
      }
      let s = this.hasCallback("fetchDidFail") ? a.clone() : null;
      try {
        for (let e of this.iterateCallbacks("requestWillFetch"))
          a = await e({ request: a.clone(), event: t });
      } catch (e) {
        if (e instanceof Error)
          throw new w("plugin-error-request-will-fetch", {
            thrownErrorMessage: e.message,
          });
      }
      let n = a.clone();
      try {
        let e;
        for (let s of ((e = await fetch(
          a,
          "navigate" === a.mode ? void 0 : this._strategy.fetchOptions,
        )),
        this.iterateCallbacks("fetchDidSucceed")))
          e = await s({ event: t, request: n, response: e });
        return e;
      } catch (e) {
        throw (
          (s &&
            (await this.runCallbacks("fetchDidFail", {
              error: e,
              event: t,
              originalRequest: s.clone(),
              request: n.clone(),
            })),
          e)
        );
      }
    }
    async fetchAndCachePut(e) {
      let t = await this.fetch(e),
        a = t.clone();
      return this.waitUntil(this.cachePut(e, a)), t;
    }
    async cacheMatch(e) {
      let t;
      let a = D(e),
        { cacheName: s, matchOptions: n } = this._strategy,
        i = await this.getCacheKey(a, "read"),
        r = { ...n, cacheName: s };
      for (let e of ((t = await caches.match(i, r)),
      this.iterateCallbacks("cachedResponseWillBeUsed")))
        t =
          (await e({
            cacheName: s,
            matchOptions: n,
            cachedResponse: t,
            request: i,
            event: this.event,
          })) || void 0;
      return t;
    }
    async cachePut(e, t) {
      let a = D(e);
      await E(0);
      let s = await this.getCacheKey(a, "write");
      if (!t) throw new w("cache-put-with-no-response", { url: R(s.url) });
      let n = await this._ensureResponseSafeToCache(t);
      if (!n) return !1;
      let { cacheName: i, matchOptions: r } = this._strategy,
        o = await self.caches.open(i),
        c = this.hasCallback("cacheDidUpdate"),
        l = c ? await _(o, s.clone(), ["__WB_REVISION__"], r) : null;
      try {
        await o.put(s, c ? n.clone() : n);
      } catch (e) {
        if (e instanceof Error)
          throw ("QuotaExceededError" === e.name && (await v()), e);
      }
      for (let e of this.iterateCallbacks("cacheDidUpdate"))
        await e({
          cacheName: i,
          oldResponse: l,
          newResponse: n.clone(),
          request: s,
          event: this.event,
        });
      return !0;
    }
    async getCacheKey(e, t) {
      let a = `${e.url} | ${t}`;
      if (!this._cacheKeys[a]) {
        let s = e;
        for (let e of this.iterateCallbacks("cacheKeyWillBeUsed"))
          s = D(
            await e({
              mode: t,
              request: s,
              event: this.event,
              params: this.params,
            }),
          );
        this._cacheKeys[a] = s;
      }
      return this._cacheKeys[a];
    }
    hasCallback(e) {
      for (let t of this._strategy.plugins) if (e in t) return !0;
      return !1;
    }
    async runCallbacks(e, t) {
      for (let a of this.iterateCallbacks(e)) await a(t);
    }
    *iterateCallbacks(e) {
      for (let t of this._strategy.plugins)
        if ("function" == typeof t[e]) {
          let a = this._pluginStateMap.get(t),
            s = (s) => {
              let n = { ...s, state: a };
              return t[e](n);
            };
          yield s;
        }
    }
    waitUntil(e) {
      return this._extendLifetimePromises.push(e), e;
    }
    async doneWaiting() {
      let e;
      for (; (e = this._extendLifetimePromises.shift()); ) await e;
    }
    destroy() {
      this._handlerDeferred.resolve(null);
    }
    async _ensureResponseSafeToCache(e) {
      let t = e,
        a = !1;
      for (let e of this.iterateCallbacks("cacheWillUpdate"))
        if (
          ((t =
            (await e({
              request: this.request,
              response: t,
              event: this.event,
            })) || void 0),
          (a = !0),
          !t)
        )
          break;
      return !a && t && 200 !== t.status && (t = void 0), t;
    }
  }
  class x {
    cacheName;
    plugins;
    fetchOptions;
    matchOptions;
    constructor(e = {}) {
      (this.cacheName = f(e.cacheName)),
        (this.plugins = e.plugins || []),
        (this.fetchOptions = e.fetchOptions),
        (this.matchOptions = e.matchOptions);
    }
    handle(e) {
      let [t] = this.handleAll(e);
      return t;
    }
    handleAll(e) {
      e instanceof FetchEvent && (e = { event: e, request: e.request });
      let t = e.event,
        a = "string" == typeof e.request ? new Request(e.request) : e.request,
        s = new S(this, {
          event: t,
          request: a,
          params: "params" in e ? e.params : void 0,
        }),
        n = this._getResponse(s, a, t),
        i = this._awaitComplete(n, s, a, t);
      return [n, i];
    }
    async _getResponse(e, t, a) {
      let s;
      await e.runCallbacks("handlerWillStart", { event: a, request: t });
      try {
        if (
          ((s = await this._handle(t, e)), void 0 === s || "error" === s.type)
        )
          throw new w("no-response", { url: t.url });
      } catch (n) {
        if (n instanceof Error) {
          for (let i of e.iterateCallbacks("handlerDidError"))
            if (void 0 !== (s = await i({ error: n, event: a, request: t })))
              break;
        }
        if (!s) throw n;
      }
      for (let n of e.iterateCallbacks("handlerWillRespond"))
        s = await n({ event: a, request: t, response: s });
      return s;
    }
    async _awaitComplete(e, t, a, s) {
      let n, i;
      try {
        n = await e;
      } catch (e) {}
      try {
        await t.runCallbacks("handlerDidRespond", {
          event: s,
          request: a,
          response: n,
        }),
          await t.doneWaiting();
      } catch (e) {
        e instanceof Error && (i = e);
      }
      if (
        (await t.runCallbacks("handlerDidComplete", {
          event: s,
          request: a,
          response: n,
          error: i,
        }),
        t.destroy(),
        i)
      )
        throw i;
    }
  }
  class k extends x {
    async _handle(e, t) {
      let a,
        s = await t.cacheMatch(e);
      if (!s)
        try {
          s = await t.fetchAndCachePut(e);
        } catch (e) {
          e instanceof Error && (a = e);
        }
      if (!s) throw new w("no-response", { url: e.url, error: a });
      return s;
    }
  }
  class T extends x {
    async _handle(e, t) {
      let a = await t.cacheMatch(e);
      if (!a) throw new w("no-response", { url: e.url });
      return a;
    }
  }
  let L = {
    cacheWillUpdate: async ({ response: e }) =>
      200 === e.status || 0 === e.status ? e : null,
  };
  class N extends x {
    _networkTimeoutSeconds;
    constructor(e = {}) {
      super(e),
        this.plugins.some((e) => "cacheWillUpdate" in e) ||
          this.plugins.unshift(L),
        (this._networkTimeoutSeconds = e.networkTimeoutSeconds || 0);
    }
    async _handle(e, t) {
      let a;
      let s = [],
        n = [];
      if (this._networkTimeoutSeconds) {
        let { id: i, promise: r } = this._getTimeoutPromise({
          request: e,
          logs: s,
          handler: t,
        });
        (a = i), n.push(r);
      }
      let i = this._getNetworkPromise({
        timeoutId: a,
        request: e,
        logs: s,
        handler: t,
      });
      n.push(i);
      let r = await t.waitUntil(
        (async () => (await t.waitUntil(Promise.race(n))) || (await i))(),
      );
      if (!r) throw new w("no-response", { url: e.url });
      return r;
    }
    _getTimeoutPromise({ request: e, logs: t, handler: a }) {
      let s;
      return {
        promise: new Promise((t) => {
          s = setTimeout(async () => {
            t(await a.cacheMatch(e));
          }, 1e3 * this._networkTimeoutSeconds);
        }),
        id: s,
      };
    }
    async _getNetworkPromise({
      timeoutId: e,
      request: t,
      logs: a,
      handler: s,
    }) {
      let n, i;
      try {
        i = await s.fetchAndCachePut(t);
      } catch (e) {
        e instanceof Error && (n = e);
      }
      return e && clearTimeout(e), (n || !i) && (i = await s.cacheMatch(t)), i;
    }
  }
  class P extends x {
    _networkTimeoutSeconds;
    constructor(e = {}) {
      super(e), (this._networkTimeoutSeconds = e.networkTimeoutSeconds || 0);
    }
    async _handle(e, t) {
      let a, s;
      try {
        let s = [t.fetch(e)];
        if (this._networkTimeoutSeconds) {
          let e = E(1e3 * this._networkTimeoutSeconds);
          s.push(e);
        }
        if (!(a = await Promise.race(s)))
          throw Error(
            `Timed out the network response after ${this._networkTimeoutSeconds} seconds.`,
          );
      } catch (e) {
        e instanceof Error && (s = e);
      }
      if (!a) throw new w("no-response", { url: e.url, error: s });
      return a;
    }
  }
  class I extends x {
    constructor(e = {}) {
      super(e),
        this.plugins.some((e) => "cacheWillUpdate" in e) ||
          this.plugins.unshift(L);
    }
    async _handle(e, t) {
      let a;
      let s = t.fetchAndCachePut(e).catch(() => {});
      t.waitUntil(s);
      let n = await t.cacheMatch(e);
      if (n);
      else
        try {
          n = await s;
        } catch (e) {
          e instanceof Error && (a = e);
        }
      if (!n) throw new w("no-response", { url: e.url, error: a });
      return n;
    }
  }
  async function U(t, a) {
    let s = null;
    if ((t.url && (s = new URL(t.url).origin), s !== self.location.origin))
      throw new w("cross-origin-copy-response", { origin: s });
    let n = t.clone(),
      i = {
        headers: new Headers(n.headers),
        status: n.status,
        statusText: n.statusText,
      },
      r = a ? a(i) : i,
      o = !(function () {
        if (void 0 === e) {
          let t = new Response("");
          if ("body" in t)
            try {
              new Response(t.body), (e = !0);
            } catch (t) {
              e = !1;
            }
          e = !1;
        }
        return e;
      })()
        ? await n.blob()
        : n.body;
    return new Response(o, r);
  }
  let A = (e, t) => t.some((t) => e instanceof t),
    F = new WeakMap(),
    M = new WeakMap(),
    O = new WeakMap(),
    B = {
      get(e, t, a) {
        if (e instanceof IDBTransaction) {
          if ("done" === t) return F.get(e);
          if ("store" === t)
            return a.objectStoreNames[1]
              ? void 0
              : a.objectStore(a.objectStoreNames[0]);
        }
        return K(e[t]);
      },
      set: (e, t, a) => ((e[t] = a), !0),
      has: (e, t) =>
        (e instanceof IDBTransaction && ("done" === t || "store" === t)) ||
        t in e,
    };
  function K(e) {
    var s;
    if (e instanceof IDBRequest)
      return (function (e) {
        let t = new Promise((t, a) => {
          let s = () => {
              e.removeEventListener("success", n),
                e.removeEventListener("error", i);
            },
            n = () => {
              t(K(e.result)), s();
            },
            i = () => {
              a(e.error), s();
            };
          e.addEventListener("success", n), e.addEventListener("error", i);
        });
        return O.set(t, e), t;
      })(e);
    if (M.has(e)) return M.get(e);
    let n =
      "function" == typeof (s = e)
        ? (
            a ||
            (a = [
              IDBCursor.prototype.advance,
              IDBCursor.prototype.continue,
              IDBCursor.prototype.continuePrimaryKey,
            ])
          ).includes(s)
          ? function (...e) {
              return s.apply(W(this), e), K(this.request);
            }
          : function (...e) {
              return K(s.apply(W(this), e));
            }
        : (s instanceof IDBTransaction &&
              (function (e) {
                if (F.has(e)) return;
                let t = new Promise((t, a) => {
                  let s = () => {
                      e.removeEventListener("complete", n),
                        e.removeEventListener("error", i),
                        e.removeEventListener("abort", i);
                    },
                    n = () => {
                      t(), s();
                    },
                    i = () => {
                      a(
                        e.error || new DOMException("AbortError", "AbortError"),
                      ),
                        s();
                    };
                  e.addEventListener("complete", n),
                    e.addEventListener("error", i),
                    e.addEventListener("abort", i);
                });
                F.set(e, t);
              })(s),
            A(
              s,
              t ||
                (t = [
                  IDBDatabase,
                  IDBObjectStore,
                  IDBIndex,
                  IDBCursor,
                  IDBTransaction,
                ]),
            ))
          ? new Proxy(s, B)
          : s;
    return n !== e && (M.set(e, n), O.set(n, e)), n;
  }
  let W = (e) => O.get(e);
  function j(
    e,
    t,
    { blocked: a, upgrade: s, blocking: n, terminated: i } = {},
  ) {
    let r = indexedDB.open(e, t),
      o = K(r);
    return (
      s &&
        r.addEventListener("upgradeneeded", (e) => {
          s(K(r.result), e.oldVersion, e.newVersion, K(r.transaction), e);
        }),
      a &&
        r.addEventListener("blocked", (e) => a(e.oldVersion, e.newVersion, e)),
      o
        .then((e) => {
          i && e.addEventListener("close", () => i()),
            n &&
              e.addEventListener("versionchange", (e) =>
                n(e.oldVersion, e.newVersion, e),
              );
        })
        .catch(() => {}),
      o
    );
  }
  let H = ["get", "getKey", "getAll", "getAllKeys", "count"],
    $ = ["put", "add", "delete", "clear"],
    V = new Map();
  function Q(e, t) {
    if (!(e instanceof IDBDatabase && !(t in e) && "string" == typeof t))
      return;
    if (V.get(t)) return V.get(t);
    let a = t.replace(/FromIndex$/, ""),
      s = t !== a,
      n = $.includes(a);
    if (
      !(a in (s ? IDBIndex : IDBObjectStore).prototype) ||
      !(n || H.includes(a))
    )
      return;
    let i = async function (e, ...t) {
      let i = this.transaction(e, n ? "readwrite" : "readonly"),
        r = i.store;
      return (
        s && (r = r.index(t.shift())),
        (await Promise.all([r[a](...t), n && i.done]))[0]
      );
    };
    return V.set(t, i), i;
  }
  B = {
    ...(i = B),
    get: (e, t, a) => Q(e, t) || i.get(e, t, a),
    has: (e, t) => !!Q(e, t) || i.has(e, t),
  };
  let G = ["continue", "continuePrimaryKey", "advance"],
    z = {},
    J = new WeakMap(),
    X = new WeakMap(),
    Y = {
      get(e, t) {
        if (!G.includes(t)) return e[t];
        let a = z[t];
        return (
          a ||
            (a = z[t] =
              function (...e) {
                J.set(this, X.get(this)[t](...e));
              }),
          a
        );
      },
    };
  async function* Z(...e) {
    let t = this;
    if ((t instanceof IDBCursor || (t = await t.openCursor(...e)), !t)) return;
    let a = new Proxy(t, Y);
    for (X.set(a, t), O.set(a, W(t)); t; )
      yield a, (t = await (J.get(a) || t.continue())), J.delete(a);
  }
  function ee(e, t) {
    return (
      (t === Symbol.asyncIterator &&
        A(e, [IDBIndex, IDBObjectStore, IDBCursor])) ||
      ("iterate" === t && A(e, [IDBIndex, IDBObjectStore]))
    );
  }
  B = {
    ...(r = B),
    get: (e, t, a) => (ee(e, t) ? Z : r.get(e, t, a)),
    has: (e, t) => ee(e, t) || r.has(e, t),
  };
  let et = "requests",
    ea = "queueName";
  class es {
    _db = null;
    async addEntry(e) {
      let t = (await this.getDb()).transaction(et, "readwrite", {
        durability: "relaxed",
      });
      await t.store.add(e), await t.done;
    }
    async getFirstEntryId() {
      let e = await this.getDb(),
        t = await e.transaction(et).store.openCursor();
      return t?.value.id;
    }
    async getAllEntriesByQueueName(e) {
      let t = await this.getDb();
      return (await t.getAllFromIndex(et, ea, IDBKeyRange.only(e))) || [];
    }
    async getEntryCountByQueueName(e) {
      return (await this.getDb()).countFromIndex(et, ea, IDBKeyRange.only(e));
    }
    async deleteEntry(e) {
      let t = await this.getDb();
      await t.delete(et, e);
    }
    async getFirstEntryByQueueName(e) {
      return await this.getEndEntryFromIndex(IDBKeyRange.only(e), "next");
    }
    async getLastEntryByQueueName(e) {
      return await this.getEndEntryFromIndex(IDBKeyRange.only(e), "prev");
    }
    async getEndEntryFromIndex(e, t) {
      let a = await this.getDb(),
        s = await a.transaction(et).store.index(ea).openCursor(e, t);
      return s?.value;
    }
    async getDb() {
      return (
        this._db ||
          (this._db = await j("serwist-background-sync", 3, {
            upgrade: this._upgradeDb,
          })),
        this._db
      );
    }
    _upgradeDb(e, t) {
      t > 0 &&
        t < 3 &&
        e.objectStoreNames.contains(et) &&
        e.deleteObjectStore(et),
        e
          .createObjectStore(et, { autoIncrement: !0, keyPath: "id" })
          .createIndex(ea, ea, { unique: !1 });
    }
  }
  class en {
    _queueName;
    _queueDb;
    constructor(e) {
      (this._queueName = e), (this._queueDb = new es());
    }
    async pushEntry(e) {
      delete e.id,
        (e.queueName = this._queueName),
        await this._queueDb.addEntry(e);
    }
    async unshiftEntry(e) {
      let t = await this._queueDb.getFirstEntryId();
      t ? (e.id = t - 1) : delete e.id,
        (e.queueName = this._queueName),
        await this._queueDb.addEntry(e);
    }
    async popEntry() {
      return this._removeEntry(
        await this._queueDb.getLastEntryByQueueName(this._queueName),
      );
    }
    async shiftEntry() {
      return this._removeEntry(
        await this._queueDb.getFirstEntryByQueueName(this._queueName),
      );
    }
    async getAll() {
      return await this._queueDb.getAllEntriesByQueueName(this._queueName);
    }
    async size() {
      return await this._queueDb.getEntryCountByQueueName(this._queueName);
    }
    async deleteEntry(e) {
      await this._queueDb.deleteEntry(e);
    }
    async _removeEntry(e) {
      return e && (await this.deleteEntry(e.id)), e;
    }
  }
  let ei = [
    "method",
    "referrer",
    "referrerPolicy",
    "mode",
    "credentials",
    "cache",
    "redirect",
    "integrity",
    "keepalive",
  ];
  class er {
    _requestData;
    static async fromRequest(e) {
      let t = { url: e.url, headers: {} };
      for (let a of ("GET" !== e.method &&
        (t.body = await e.clone().arrayBuffer()),
      e.headers.forEach((e, a) => {
        t.headers[a] = e;
      }),
      ei))
        void 0 !== e[a] && (t[a] = e[a]);
      return new er(t);
    }
    constructor(e) {
      "navigate" === e.mode && (e.mode = "same-origin"),
        (this._requestData = e);
    }
    toObject() {
      let e = Object.assign({}, this._requestData);
      return (
        (e.headers = Object.assign({}, this._requestData.headers)),
        e.body && (e.body = e.body.slice(0)),
        e
      );
    }
    toRequest() {
      return new Request(this._requestData.url, this._requestData);
    }
    clone() {
      return new er(this.toObject());
    }
  }
  let eo = "serwist-background-sync",
    ec = new Set(),
    el = (e) => {
      let t = {
        request: new er(e.requestData).toRequest(),
        timestamp: e.timestamp,
      };
      return e.metadata && (t.metadata = e.metadata), t;
    };
  class eh {
    _name;
    _onSync;
    _maxRetentionTime;
    _queueStore;
    _forceSyncFallback;
    _syncInProgress = !1;
    _requestsAddedDuringSync = !1;
    constructor(
      e,
      { forceSyncFallback: t, onSync: a, maxRetentionTime: s } = {},
    ) {
      if (ec.has(e)) throw new w("duplicate-queue-name", { name: e });
      ec.add(e),
        (this._name = e),
        (this._onSync = a || this.replayRequests),
        (this._maxRetentionTime = s || 10080),
        (this._forceSyncFallback = !!t),
        (this._queueStore = new en(this._name)),
        this._addSyncListener();
    }
    get name() {
      return this._name;
    }
    async pushRequest(e) {
      await this._addRequest(e, "push");
    }
    async unshiftRequest(e) {
      await this._addRequest(e, "unshift");
    }
    async popRequest() {
      return this._removeRequest("pop");
    }
    async shiftRequest() {
      return this._removeRequest("shift");
    }
    async getAll() {
      let e = await this._queueStore.getAll(),
        t = Date.now(),
        a = [];
      for (let s of e) {
        let e = 6e4 * this._maxRetentionTime;
        t - s.timestamp > e
          ? await this._queueStore.deleteEntry(s.id)
          : a.push(el(s));
      }
      return a;
    }
    async size() {
      return await this._queueStore.size();
    }
    async _addRequest(
      { request: e, metadata: t, timestamp: a = Date.now() },
      s,
    ) {
      let n = {
        requestData: (await er.fromRequest(e.clone())).toObject(),
        timestamp: a,
      };
      switch ((t && (n.metadata = t), s)) {
        case "push":
          await this._queueStore.pushEntry(n);
          break;
        case "unshift":
          await this._queueStore.unshiftEntry(n);
      }
      this._syncInProgress
        ? (this._requestsAddedDuringSync = !0)
        : await this.registerSync();
    }
    async _removeRequest(e) {
      let t;
      let a = Date.now();
      switch (e) {
        case "pop":
          t = await this._queueStore.popEntry();
          break;
        case "shift":
          t = await this._queueStore.shiftEntry();
      }
      if (t) {
        let s = 6e4 * this._maxRetentionTime;
        return a - t.timestamp > s ? this._removeRequest(e) : el(t);
      }
    }
    async replayRequests() {
      let e;
      for (; (e = await this.shiftRequest()); )
        try {
          await fetch(e.request.clone());
        } catch (t) {
          throw (
            (await this.unshiftRequest(e),
            new w("queue-replay-failed", { name: this._name }))
          );
        }
    }
    async registerSync() {
      if ("sync" in self.registration && !this._forceSyncFallback)
        try {
          await self.registration.sync.register(`${eo}:${this._name}`);
        } catch (e) {}
    }
    _addSyncListener() {
      "sync" in self.registration && !this._forceSyncFallback
        ? self.addEventListener("sync", (e) => {
            if (e.tag === `${eo}:${this._name}`) {
              let t = async () => {
                let t;
                this._syncInProgress = !0;
                try {
                  await this._onSync({ queue: this });
                } catch (e) {
                  if (e instanceof Error) throw e;
                } finally {
                  this._requestsAddedDuringSync &&
                    !(t && !e.lastChance) &&
                    (await this.registerSync()),
                    (this._syncInProgress = !1),
                    (this._requestsAddedDuringSync = !1);
                }
              };
              e.waitUntil(t());
            }
          })
        : this._onSync({ queue: this });
    }
    static get _queueNames() {
      return ec;
    }
  }
  class eu {
    _queue;
    constructor(e, t) {
      this._queue = new eh(e, t);
    }
    fetchDidFail = async ({ request: e }) => {
      await this._queue.pushRequest({ request: e });
    };
  }
  let ed = (e) => (e && "object" == typeof e ? e : { handle: e });
  class ef {
    handler;
    match;
    method;
    catchHandler;
    constructor(e, t, a = "GET") {
      (this.handler = ed(t)), (this.match = e), (this.method = a);
    }
    setCatchHandler(e) {
      this.catchHandler = ed(e);
    }
  }
  class ep extends ef {
    _allowlist;
    _denylist;
    constructor(e, { allowlist: t = [/./], denylist: a = [] } = {}) {
      super((e) => this._match(e), e),
        (this._allowlist = t),
        (this._denylist = a);
    }
    _match({ url: e, request: t }) {
      if (t && "navigate" !== t.mode) return !1;
      let a = e.pathname + e.search;
      for (let e of this._denylist) if (e.test(a)) return !1;
      return !!this._allowlist.some((e) => e.test(a));
    }
  }
  class ew extends ef {
    constructor(e, t, a) {
      super(
        ({ url: t }) => {
          let a = e.exec(t.href);
          if (a && (t.origin === location.origin || 0 === a.index))
            return a.slice(1);
        },
        t,
        a,
      );
    }
  }
  class ey {
    _routes;
    _defaultHandlerMap;
    _catchHandler;
    constructor() {
      (this._routes = new Map()), (this._defaultHandlerMap = new Map());
    }
    get routes() {
      return this._routes;
    }
    addFetchListener() {
      self.addEventListener("fetch", (e) => {
        let { request: t } = e,
          a = this.handleRequest({ request: t, event: e });
        a && e.respondWith(a);
      });
    }
    addCacheListener() {
      self.addEventListener("message", (e) => {
        if (e.data && "CACHE_URLS" === e.data.type) {
          let { payload: t } = e.data,
            a = Promise.all(
              t.urlsToCache.map((t) => {
                "string" == typeof t && (t = [t]);
                let a = new Request(...t);
                return this.handleRequest({ request: a, event: e });
              }),
            );
          e.waitUntil(a),
            e.ports?.[0] && a.then(() => e.ports[0].postMessage(!0));
        }
      });
    }
    handleRequest({ request: e, event: t }) {
      let a;
      let s = new URL(e.url, location.href);
      if (!s.protocol.startsWith("http")) return;
      let n = s.origin === location.origin,
        { params: i, route: r } = this.findMatchingRoute({
          event: t,
          request: e,
          sameOrigin: n,
          url: s,
        }),
        o = r?.handler,
        c = e.method;
      if (
        (!o &&
          this._defaultHandlerMap.has(c) &&
          (o = this._defaultHandlerMap.get(c)),
        !o)
      )
        return;
      try {
        a = o.handle({ url: s, request: e, event: t, params: i });
      } catch (e) {
        a = Promise.reject(e);
      }
      let l = r?.catchHandler;
      return (
        a instanceof Promise &&
          (this._catchHandler || l) &&
          (a = a.catch(async (a) => {
            if (l)
              try {
                return await l.handle({
                  url: s,
                  request: e,
                  event: t,
                  params: i,
                });
              } catch (e) {
                e instanceof Error && (a = e);
              }
            if (this._catchHandler)
              return this._catchHandler.handle({
                url: s,
                request: e,
                event: t,
              });
            throw a;
          })),
        a
      );
    }
    findMatchingRoute({ url: e, sameOrigin: t, request: a, event: s }) {
      for (let n of this._routes.get(a.method) || []) {
        let i;
        let r = n.match({ url: e, sameOrigin: t, request: a, event: s });
        if (r)
          return (
            Array.isArray((i = r)) && 0 === i.length
              ? (i = void 0)
              : r.constructor === Object && 0 === Object.keys(r).length
                ? (i = void 0)
                : "boolean" == typeof r && (i = void 0),
            { route: n, params: i }
          );
      }
      return {};
    }
    setDefaultHandler(e, t = "GET") {
      this._defaultHandlerMap.set(t, ed(e));
    }
    setCatchHandler(e) {
      this._catchHandler = ed(e);
    }
    registerRoute(e) {
      this._routes.has(e.method) || this._routes.set(e.method, []),
        this._routes.get(e.method).push(e);
    }
    unregisterRoute(e) {
      if (!this._routes.has(e.method))
        throw new w("unregister-route-but-not-found-with-method", {
          method: e.method,
        });
      let t = this._routes.get(e.method).indexOf(e);
      if (t > -1) this._routes.get(e.method).splice(t, 1);
      else throw new w("unregister-route-route-not-registered");
    }
  }
  let eg = () => (
    s || ((s = new ey()).addFetchListener(), s.addCacheListener()), s
  );
  function em(e, t, a) {
    let s;
    if ("string" == typeof e) {
      let n = new URL(e, location.href);
      s = new ef(({ url: e }) => e.href === n.href, t, a);
    } else if (e instanceof RegExp) s = new ew(e, t, a);
    else if ("function" == typeof e) s = new ef(e, t, a);
    else if (e instanceof ef) s = e;
    else
      throw new w("unsupported-route-type", {
        moduleName: "@serwist/routing",
        funcName: "registerRoute",
        paramName: "capture",
      });
    return eg().registerRoute(s), s;
  }
  let e_ = "www.google-analytics.com",
    eb = "www.googletagmanager.com",
    ev = /^\/(\w+\/)?collect/,
    eR =
      (e) =>
      async ({ queue: t }) => {
        let a;
        for (; (a = await t.shiftRequest()); ) {
          let { request: s, timestamp: n } = a,
            i = new URL(s.url);
          try {
            let t =
                "POST" === s.method
                  ? new URLSearchParams(await s.clone().text())
                  : i.searchParams,
              a = n - (Number(t.get("qt")) || 0),
              r = Date.now() - a;
            if ((t.set("qt", String(r)), e.parameterOverrides))
              for (let a of Object.keys(e.parameterOverrides)) {
                let s = e.parameterOverrides[a];
                t.set(a, s);
              }
            "function" == typeof e.hitFilter && e.hitFilter.call(null, t),
              await fetch(
                new Request(i.origin + i.pathname, {
                  body: t.toString(),
                  method: "POST",
                  mode: "cors",
                  credentials: "omit",
                  headers: { "Content-Type": "text/plain" },
                }),
              );
          } catch (e) {
            throw (await t.unshiftRequest(a), e);
          }
        }
      },
    eE = (e) => {
      let t = ({ url: e }) => e.hostname === e_ && ev.test(e.pathname),
        a = new P({ plugins: [e] });
      return [new ef(t, a, "GET"), new ef(t, a, "POST")];
    },
    eq = (e) =>
      new ef(
        ({ url: e }) => e.hostname === e_ && "/analytics.js" === e.pathname,
        new N({ cacheName: e }),
        "GET",
      ),
    eC = (e) =>
      new ef(
        ({ url: e }) => e.hostname === eb && "/gtag/js" === e.pathname,
        new N({ cacheName: e }),
        "GET",
      ),
    eD = (e) =>
      new ef(
        ({ url: e }) => e.hostname === eb && "/gtm.js" === e.pathname,
        new N({ cacheName: e }),
        "GET",
      ),
    eS = (e = {}) => {
      let t = u(e.cacheName),
        a = new eu("serwist-google-analytics", {
          maxRetentionTime: 2880,
          onSync: eR(e),
        }),
        s = [eD(t), eq(t), eC(t), ...eE(a)],
        n = new ey();
      for (let e of s) n.registerRoute(e);
      n.addFetchListener();
    };
  class ex extends x {
    _fallbackToNetwork;
    static defaultPrecacheCacheabilityPlugin = {
      cacheWillUpdate: async ({ response: e }) =>
        !e || e.status >= 400 ? null : e,
    };
    static copyRedirectedCacheableResponsesPlugin = {
      cacheWillUpdate: async ({ response: e }) =>
        e.redirected ? await U(e) : e,
    };
    constructor(e = {}) {
      (e.cacheName = d(e.cacheName)),
        super(e),
        (this._fallbackToNetwork = !1 !== e.fallbackToNetwork),
        this.plugins.push(ex.copyRedirectedCacheableResponsesPlugin);
    }
    async _handle(e, t) {
      return (
        (await t.cacheMatch(e)) ||
        (t.event && "install" === t.event.type
          ? await this._handleInstall(e, t)
          : await this._handleFetch(e, t))
      );
    }
    async _handleFetch(e, t) {
      let a;
      let s = t.params || {};
      if (this._fallbackToNetwork) {
        let n = s.integrity,
          i = e.integrity,
          r = !i || i === n;
        (a = await t.fetch(
          new Request(e, { integrity: "no-cors" !== e.mode ? i || n : void 0 }),
        )),
          n &&
            r &&
            "no-cors" !== e.mode &&
            (this._useDefaultCacheabilityPluginIfNeeded(),
            await t.cachePut(e, a.clone()));
      } else
        throw new w("missing-precache-entry", {
          cacheName: this.cacheName,
          url: e.url,
        });
      return a;
    }
    async _handleInstall(e, t) {
      this._useDefaultCacheabilityPluginIfNeeded();
      let a = await t.fetch(e);
      if (!(await t.cachePut(e, a.clone())))
        throw new w("bad-precaching-response", {
          url: e.url,
          status: a.status,
        });
      return a;
    }
    _useDefaultCacheabilityPluginIfNeeded() {
      let e = null,
        t = 0;
      for (let [a, s] of this.plugins.entries())
        s !== ex.copyRedirectedCacheableResponsesPlugin &&
          (s === ex.defaultPrecacheCacheabilityPlugin && (e = a),
          s.cacheWillUpdate && t++);
      0 === t
        ? this.plugins.push(ex.defaultPrecacheCacheabilityPlugin)
        : t > 1 && null !== e && this.plugins.splice(e, 1);
    }
  }
  class ek {
    _precacheController;
    constructor({ precacheController: e }) {
      this._precacheController = e;
    }
    cacheKeyWillBeUsed = async ({ request: e, params: t }) => {
      let a = t?.cacheKey || this._precacheController.getCacheKeyForURL(e.url);
      return a ? new Request(a, { headers: e.headers }) : e;
    };
  }
  class eT {
    updatedURLs = [];
    notUpdatedURLs = [];
    handlerWillStart = async ({ request: e, state: t }) => {
      t && (t.originalRequest = e);
    };
    cachedResponseWillBeUsed = async ({
      event: e,
      state: t,
      cachedResponse: a,
    }) => {
      if (
        "install" === e.type &&
        t?.originalRequest &&
        t.originalRequest instanceof Request
      ) {
        let e = t.originalRequest.url;
        a ? this.notUpdatedURLs.push(e) : this.updatedURLs.push(e);
      }
      return a;
    };
  }
  class eL {
    _installAndActiveListenersAdded;
    _strategy;
    _urlsToCacheKeys = new Map();
    _urlsToCacheModes = new Map();
    _cacheKeysToIntegrities = new Map();
    constructor({
      cacheName: e,
      plugins: t = [],
      fallbackToNetwork: a = !0,
    } = {}) {
      (this._strategy = new ex({
        cacheName: d(e),
        plugins: [...t, new ek({ precacheController: this })],
        fallbackToNetwork: a,
      })),
        (this.install = this.install.bind(this)),
        (this.activate = this.activate.bind(this));
    }
    get strategy() {
      return this._strategy;
    }
    precache(e) {
      this.addToCacheList(e),
        this._installAndActiveListenersAdded ||
          (self.addEventListener("install", this.install),
          self.addEventListener("activate", this.activate),
          (this._installAndActiveListenersAdded = !0));
    }
    addToCacheList(e) {
      let t = [];
      for (let a of e) {
        "string" == typeof a
          ? t.push(a)
          : a && void 0 === a.revision && t.push(a.url);
        let { cacheKey: e, url: s } = (function (e) {
            if (!e)
              throw new w("add-to-cache-list-unexpected-type", { entry: e });
            if ("string" == typeof e) {
              let t = new URL(e, location.href);
              return { cacheKey: t.href, url: t.href };
            }
            let { revision: t, url: a } = e;
            if (!a)
              throw new w("add-to-cache-list-unexpected-type", { entry: e });
            if (!t) {
              let e = new URL(a, location.href);
              return { cacheKey: e.href, url: e.href };
            }
            let s = new URL(a, location.href),
              n = new URL(a, location.href);
            return (
              s.searchParams.set("__WB_REVISION__", t),
              { cacheKey: s.href, url: n.href }
            );
          })(a),
          n = "string" != typeof a && a.revision ? "reload" : "default";
        if (this._urlsToCacheKeys.has(s) && this._urlsToCacheKeys.get(s) !== e)
          throw new w("add-to-cache-list-conflicting-entries", {
            firstEntry: this._urlsToCacheKeys.get(s),
            secondEntry: e,
          });
        if ("string" != typeof a && a.integrity) {
          if (
            this._cacheKeysToIntegrities.has(e) &&
            this._cacheKeysToIntegrities.get(e) !== a.integrity
          )
            throw new w("add-to-cache-list-conflicting-integrities", {
              url: s,
            });
          this._cacheKeysToIntegrities.set(e, a.integrity);
        }
        this._urlsToCacheKeys.set(s, e),
          this._urlsToCacheModes.set(s, n),
          t.length > 0 &&
            console.warn(`Serwist is precaching URLs without revision info: ${t.join(", ")}
This is generally NOT safe. Learn more at https://bit.ly/wb-precache`);
      }
    }
    install(e) {
      return C(e, async () => {
        let t = new eT();
        for (let [a, s] of (this.strategy.plugins.push(t),
        this._urlsToCacheKeys)) {
          let t = this._cacheKeysToIntegrities.get(s),
            n = this._urlsToCacheModes.get(a),
            i = new Request(a, {
              integrity: t,
              cache: n,
              credentials: "same-origin",
            });
          await Promise.all(
            this.strategy.handleAll({
              params: { cacheKey: s },
              request: i,
              event: e,
            }),
          );
        }
        let { updatedURLs: a, notUpdatedURLs: s } = t;
        return { updatedURLs: a, notUpdatedURLs: s };
      });
    }
    activate(e) {
      return C(e, async () => {
        let e = await self.caches.open(this.strategy.cacheName),
          t = await e.keys(),
          a = new Set(this._urlsToCacheKeys.values()),
          s = [];
        for (let n of t) a.has(n.url) || (await e.delete(n), s.push(n.url));
        return { deletedURLs: s };
      });
    }
    getURLsToCacheKeys() {
      return this._urlsToCacheKeys;
    }
    getCachedURLs() {
      return [...this._urlsToCacheKeys.keys()];
    }
    getCacheKeyForURL(e) {
      let t = new URL(e, location.href);
      return this._urlsToCacheKeys.get(t.href);
    }
    getIntegrityForCacheKey(e) {
      return this._cacheKeysToIntegrities.get(e);
    }
    async matchPrecache(e) {
      let t = e instanceof Request ? e.url : e,
        a = this.getCacheKeyForURL(t);
      if (a) return (await self.caches.open(this.strategy.cacheName)).match(a);
    }
    createHandlerBoundToURL(e) {
      let t = this.getCacheKeyForURL(e);
      if (!t) throw new w("non-precached-url", { url: e });
      return (a) => (
        (a.request = new Request(e)),
        (a.params = { cacheKey: t, ...a.params }),
        this.strategy.handle(a)
      );
    }
  }
  let eN = () => (n || (n = new eL()), n);
  class eP {
    _fallbackURL;
    _precacheController;
    constructor({ fallbackURL: e, precacheController: t }) {
      (this._fallbackURL = e), (this._precacheController = t || eN());
    }
    handlerDidError = () =>
      this._precacheController.matchPrecache(this._fallbackURL);
  }
  class eI extends ef {
    constructor(e, t) {
      super(({ request: a }) => {
        let s = e.getURLsToCacheKeys();
        for (let n of (function* (
          e,
          {
            ignoreURLParametersMatching: t = [/^utm_/, /^fbclid$/],
            directoryIndex: a = "index.html",
            cleanURLs: s = !0,
            urlManipulation: n,
          } = {},
        ) {
          let i = new URL(e, location.href);
          (i.hash = ""), yield i.href;
          let r = (function (e, t = []) {
            for (let a of [...e.searchParams.keys()])
              t.some((e) => e.test(a)) && e.searchParams.delete(a);
            return e;
          })(i, t);
          if ((yield r.href, a && r.pathname.endsWith("/"))) {
            let e = new URL(r.href);
            (e.pathname += a), yield e.href;
          }
          if (s) {
            let e = new URL(r.href);
            (e.pathname += ".html"), yield e.href;
          }
          if (n) for (let e of n({ url: i })) yield e.href;
        })(a.url, t)) {
          let t = s.get(n);
          if (t) {
            let a = e.getIntegrityForCacheKey(t);
            return { cacheKey: t, integrity: a };
          }
        }
      }, e.strategy);
    }
  }
  let eU = "-precache-",
    eA = async (e, t = eU) => {
      let a = (await self.caches.keys()).filter(
        (a) => a.includes(t) && a.includes(self.registration.scope) && a !== e,
      );
      return await Promise.all(a.map((e) => self.caches.delete(e))), a;
    };
  function eF(e, t) {
    eN().precache(e), em(new eI(eN(), t));
  }
  let eM = (e, t, a) =>
      !a.some((a) => e.headers.has(a) && t.headers.has(a)) ||
      a.every((a) => {
        let s = e.headers.has(a) === t.headers.has(a),
          n = e.headers.get(a) === t.headers.get(a);
        return s && n;
      }),
    eO = ["content-length", "etag", "last-modified"],
    eB =
      "undefined" != typeof navigator &&
      /^((?!chrome|android).)*safari/i.test(navigator.userAgent);
  function eK(e) {
    return { cacheName: e.cacheName, updatedURL: e.request.url };
  }
  class eW {
    _headersToCheck;
    _generatePayload;
    _notifyAllClients;
    constructor({
      generatePayload: e,
      headersToCheck: t,
      notifyAllClients: a,
    } = {}) {
      (this._headersToCheck = t || eO),
        (this._generatePayload = e || eK),
        (this._notifyAllClients = a ?? !0);
    }
    async notifyIfUpdated(e) {
      if (
        e.oldResponse &&
        !eM(e.oldResponse, e.newResponse, this._headersToCheck)
      ) {
        let t = {
          type: "CACHE_UPDATED",
          meta: "serwist-broadcast-update",
          payload: this._generatePayload(e),
        };
        if ("navigate" === e.request.mode) {
          let t;
          e.event instanceof FetchEvent && (t = e.event.resultingClientId),
            (!(await q(t)) || eB) && (await E(3500));
        }
        if (this._notifyAllClients)
          for (let e of await self.clients.matchAll({ type: "window" }))
            e.postMessage(t);
        else if (e.event instanceof FetchEvent) {
          let a = await self.clients.get(e.event.clientId);
          a?.postMessage(t);
        }
      }
    }
  }
  class ej {
    _broadcastUpdate;
    constructor(e) {
      this._broadcastUpdate = new eW(e);
    }
    cacheDidUpdate = async (e) => {
      b(this._broadcastUpdate.notifyIfUpdated(e));
    };
  }
  class eH {
    _statuses;
    _headers;
    constructor(e = {}) {
      (this._statuses = e.statuses), (this._headers = e.headers);
    }
    isResponseCacheable(e) {
      let t = !0;
      return (
        this._statuses && (t = this._statuses.includes(e.status)),
        this._headers &&
          t &&
          (t = Object.keys(this._headers).some(
            (t) => e.headers.get(t) === this._headers[t],
          )),
        t
      );
    }
  }
  class e$ {
    _cacheableResponse;
    constructor(e) {
      this._cacheableResponse = new eH(e);
    }
    cacheWillUpdate = async ({ response: e }) =>
      this._cacheableResponse.isResponseCacheable(e) ? e : null;
  }
  let eV = "cache-entries",
    eQ = (e) => {
      let t = new URL(e, location.href);
      return (t.hash = ""), t.href;
    };
  class eG {
    _cacheName;
    _db = null;
    constructor(e) {
      this._cacheName = e;
    }
    _upgradeDb(e) {
      let t = e.createObjectStore(eV, { keyPath: "id" });
      t.createIndex("cacheName", "cacheName", { unique: !1 }),
        t.createIndex("timestamp", "timestamp", { unique: !1 });
    }
    _upgradeDbAndDeleteOldDbs(e) {
      this._upgradeDb(e),
        this._cacheName &&
          (function (e, { blocked: t } = {}) {
            let a = indexedDB.deleteDatabase(e);
            t && a.addEventListener("blocked", (e) => t(e.oldVersion, e)),
              K(a).then(() => void 0);
          })(this._cacheName);
    }
    async setTimestamp(e, t) {
      let a = {
          url: (e = eQ(e)),
          timestamp: t,
          cacheName: this._cacheName,
          id: this._getId(e),
        },
        s = (await this.getDb()).transaction(eV, "readwrite", {
          durability: "relaxed",
        });
      await s.store.put(a), await s.done;
    }
    async getTimestamp(e) {
      let t = await this.getDb(),
        a = await t.get(eV, this._getId(e));
      return a?.timestamp;
    }
    async expireEntries(e, t) {
      let a = await this.getDb(),
        s = await a
          .transaction(eV)
          .store.index("timestamp")
          .openCursor(null, "prev"),
        n = [],
        i = 0;
      for (; s; ) {
        let a = s.value;
        a.cacheName === this._cacheName &&
          ((e && a.timestamp < e) || (t && i >= t) ? n.push(s.value) : i++),
          (s = await s.continue());
      }
      let r = [];
      for (let e of n) await a.delete(eV, e.id), r.push(e.url);
      return r;
    }
    _getId(e) {
      return `${this._cacheName}|${eQ(e)}`;
    }
    async getDb() {
      return (
        this._db ||
          (this._db = await j("serwist-expiration", 1, {
            upgrade: this._upgradeDbAndDeleteOldDbs.bind(this),
          })),
        this._db
      );
    }
  }
  class ez {
    _isRunning = !1;
    _rerunRequested = !1;
    _maxEntries;
    _maxAgeSeconds;
    _matchOptions;
    _cacheName;
    _timestampModel;
    constructor(e, t = {}) {
      (this._maxEntries = t.maxEntries),
        (this._maxAgeSeconds = t.maxAgeSeconds),
        (this._matchOptions = t.matchOptions),
        (this._cacheName = e),
        (this._timestampModel = new eG(e));
    }
    async expireEntries() {
      if (this._isRunning) {
        this._rerunRequested = !0;
        return;
      }
      this._isRunning = !0;
      let e = this._maxAgeSeconds ? Date.now() - 1e3 * this._maxAgeSeconds : 0,
        t = await this._timestampModel.expireEntries(e, this._maxEntries),
        a = await self.caches.open(this._cacheName);
      for (let e of t) await a.delete(e, this._matchOptions);
      (this._isRunning = !1),
        this._rerunRequested &&
          ((this._rerunRequested = !1), b(this.expireEntries()));
    }
    async updateTimestamp(e) {
      await this._timestampModel.setTimestamp(e, Date.now());
    }
    async isURLExpired(e) {
      if (!this._maxAgeSeconds) return !1;
      let t = await this._timestampModel.getTimestamp(e),
        a = Date.now() - 1e3 * this._maxAgeSeconds;
      return void 0 === t || t < a;
    }
    async delete() {
      (this._rerunRequested = !1),
        await this._timestampModel.expireEntries(1 / 0);
    }
  }
  class eJ {
    _config;
    _maxAgeSeconds;
    _cacheExpirations;
    constructor(e = {}) {
      if (
        ((this._config = e),
        (this._maxAgeSeconds = e.maxAgeSeconds),
        (this._cacheExpirations = new Map()),
        e.purgeOnQuotaError)
      ) {
        var t;
        (t = () => this.deleteCacheAndMetadata()), y.add(t);
      }
    }
    _getCacheExpiration(e) {
      if (e === f()) throw new w("expire-custom-caches-only");
      let t = this._cacheExpirations.get(e);
      return (
        t || ((t = new ez(e, this._config)), this._cacheExpirations.set(e, t)),
        t
      );
    }
    cachedResponseWillBeUsed = async ({
      event: e,
      request: t,
      cacheName: a,
      cachedResponse: s,
    }) => {
      if (!s) return null;
      let n = this._isResponseDateFresh(s),
        i = this._getCacheExpiration(a);
      b(i.expireEntries());
      let r = i.updateTimestamp(t.url);
      if (e)
        try {
          e.waitUntil(r);
        } catch (e) {}
      return n ? s : null;
    };
    _isResponseDateFresh(e) {
      if (!this._maxAgeSeconds) return !0;
      let t = this._getDateHeaderTimestamp(e);
      return null === t || t >= Date.now() - 1e3 * this._maxAgeSeconds;
    }
    _getDateHeaderTimestamp(e) {
      if (!e.headers.has("date")) return null;
      let t = new Date(e.headers.get("date")).getTime();
      return Number.isNaN(t) ? null : t;
    }
    cacheDidUpdate = async ({ cacheName: e, request: t }) => {
      let a = this._getCacheExpiration(e);
      await a.updateTimestamp(t.url), await a.expireEntries();
    };
    async deleteCacheAndMetadata() {
      for (let [e, t] of this._cacheExpirations)
        await self.caches.delete(e), await t.delete();
      this._cacheExpirations = new Map();
    }
  }
  async function eX(e, t) {
    try {
      if (206 === t.status) return t;
      let a = e.headers.get("range");
      if (!a) throw new w("no-range-header");
      let s = (function (e) {
          let t = e.trim().toLowerCase();
          if (!t.startsWith("bytes="))
            throw new w("unit-must-be-bytes", { normalizedRangeHeader: t });
          if (t.includes(","))
            throw new w("single-range-only", { normalizedRangeHeader: t });
          let a = /(\d*)-(\d*)/.exec(t);
          if (!a || !(a[1] || a[2]))
            throw new w("invalid-range-values", { normalizedRangeHeader: t });
          return {
            start: "" === a[1] ? void 0 : Number(a[1]),
            end: "" === a[2] ? void 0 : Number(a[2]),
          };
        })(a),
        n = await t.blob(),
        i = (function (e, t, a) {
          let s, n;
          let i = e.size;
          if ((a && a > i) || (t && t < 0))
            throw new w("range-not-satisfiable", { size: i, end: a, start: t });
          return (
            void 0 !== t && void 0 !== a
              ? ((s = t), (n = a + 1))
              : void 0 !== t && void 0 === a
                ? ((s = t), (n = i))
                : void 0 !== a && void 0 === t && ((s = i - a), (n = i)),
            { start: s, end: n }
          );
        })(n, s.start, s.end),
        r = n.slice(i.start, i.end),
        o = r.size,
        c = new Response(r, {
          status: 206,
          statusText: "Partial Content",
          headers: t.headers,
        });
      return (
        c.headers.set("Content-Length", String(o)),
        c.headers.set(
          "Content-Range",
          `bytes ${i.start}-${i.end - 1}/${n.size}`,
        ),
        c
      );
    } catch (e) {
      return new Response("", {
        status: 416,
        statusText: "Range Not Satisfiable",
      });
    }
  }
  class eY {
    cachedResponseWillBeUsed = async ({ request: e, cachedResponse: t }) =>
      t && e.headers.has("range") ? await eX(e, t) : t;
  }
  let eZ = () => {
      self.__WB_DISABLE_DEV_LOGS = !0;
    },
    e0 = ({ runtimeCaching: e, entries: t, precacheOptions: a }) => (
      eF(
        t.map(({ url: e, revision: t }) => ({
          url: "string" == typeof e ? e : e.toString(),
          revision: t,
        })),
        a,
      ),
      (e = e.map(
        (e) => (
          !e.options ||
            e.options.precacheFallback ||
            e.options.plugins?.some((e) => "handlerDidError" in e) ||
            (e.options.plugins || (e.options.plugins = []),
            e.options.plugins.push({
              async handlerDidError(e) {
                for (let {
                  matcher: a,
                  url: s,
                  cacheMatchOptions: n = { ignoreSearch: !0 },
                } of t)
                  if (a(e)) return caches.match(s, n);
                return Response.error();
              },
            })),
          e
        ),
      ))
    ),
    e1 = ({
      precacheEntries: e,
      precacheOptions: t,
      cleanupOutdatedCaches: a = !1,
      ...s
    }) => {
      if (
        (e && e.length > 0 && eF(e, t),
        a &&
          self.addEventListener("activate", (e) => {
            let t = d();
            e.waitUntil(eA(t).then((e) => {}));
          }),
        s.navigateFallback)
      ) {
        var n;
        em(
          new ep(((n = s.navigateFallback), eN().createHandlerBoundToURL(n)), {
            allowlist: s.navigateFallbackAllowlist,
            denylist: s.navigateFallbackDenylist,
          }),
        );
      }
    },
    e2 = (e) => null != e,
    e3 = {
      CacheFirst: k,
      CacheOnly: T,
      NetworkFirst: N,
      NetworkOnly: P,
      StaleWhileRevalidate: I,
    },
    e6 = (...e) => {
      for (let t of e)
        if ("string" == typeof t.handler) {
          let {
              cacheName: e,
              networkTimeoutSeconds: a,
              fetchOptions: s,
              matchOptions: n,
              plugins: i,
              backgroundSync: r,
              broadcastUpdate: o,
              cacheableResponse: c,
              expiration: l,
              precacheFallback: h,
              rangeRequests: u,
            } = t.options,
            d = e3[t.handler];
          em(
            t.urlPattern,
            new d({
              cacheName: e ?? void 0,
              networkTimeoutSeconds: a,
              fetchOptions: s,
              matchOptions: n,
              plugins: [
                ...(i ?? []),
                r && new eu(r.name, r.options),
                o && new ej({ channelName: o.channelName, ...o.options }),
                c && new e$(c),
                l && new eJ(l),
                h && new eP(h),
                u ? new eY() : void 0,
              ].filter(e2),
            }),
            t.method,
          );
        } else em(t.urlPattern, t.handler, t.method);
    };
  (({
    precacheEntries: e,
    precacheOptions: t,
    cleanupOutdatedCaches: a,
    skipWaiting: s = !1,
    importScripts: n,
    navigationPreload: i = !1,
    cacheId: r,
    clientsClaim: o = !1,
    runtimeCaching: c,
    offlineAnalyticsConfig: l,
    disableDevLogs: u,
    fallbacks: d,
    ...f
  }) => {
    n && n.length > 0 && self.importScripts(...n),
      i &&
        self.registration?.navigationPreload &&
        self.addEventListener("activate", (e) => {
          e.waitUntil(
            self.registration.navigationPreload.enable().then(() => {}),
          );
        }),
      void 0 !== r && h({ prefix: r }),
      s
        ? self.skipWaiting()
        : self.addEventListener("message", (e) => {
            e.data && "SKIP_WAITING" === e.data.type && self.skipWaiting();
          }),
      o && self.addEventListener("activate", () => self.clients.claim()),
      e1({
        precacheEntries: e,
        precacheOptions: t,
        cleanupOutdatedCaches: a,
        ...(f.navigateFallback && {
          navigateFallback: f.navigateFallback,
          navigateFallbackAllowlist: f.navigateFallbackAllowlist,
          navigateFallbackDenylist: f.navigateFallbackDenylist,
        }),
      }),
      void 0 !== c &&
        (void 0 !== d && (c = e0({ ...d, runtimeCaching: c })), e6(...c)),
      void 0 !== l && ("boolean" == typeof l ? l && eS() : eS(l)),
      u && eZ();
  })({
    precacheEntries: [
      { revision: null, url: "/_next/static/chunks/105-edc297f21bc1b1da.js" },
      { revision: null, url: "/_next/static/chunks/154-da1b0db4ea683616.js" },
      { revision: null, url: "/_next/static/chunks/262-84ec63a63806591c.js" },
      { revision: null, url: "/_next/static/chunks/292-58e4fc2677a39b1c.js" },
      { revision: null, url: "/_next/static/chunks/347-976d9586103137ce.js" },
      { revision: null, url: "/_next/static/chunks/354-6166e04a3971f13e.js" },
      { revision: null, url: "/_next/static/chunks/37-dfe754619aee4c57.js" },
      { revision: null, url: "/_next/static/chunks/451-ea06e12bd14e99db.js" },
      { revision: null, url: "/_next/static/chunks/460-c18021f786b58cf1.js" },
      { revision: null, url: "/_next/static/chunks/58-a13ea83ebad64c86.js" },
      { revision: null, url: "/_next/static/chunks/599-a55fb5f5952d7bf4.js" },
      {
        revision: null,
        url: "/_next/static/chunks/5d752a83-fa78d40dacde85ea.js",
      },
      { revision: null, url: "/_next/static/chunks/660-e1d3e0cafa30381d.js" },
      { revision: null, url: "/_next/static/chunks/667.98aef6c6e899ea93.js" },
      { revision: null, url: "/_next/static/chunks/728-9aa82f644010de3b.js" },
      { revision: null, url: "/_next/static/chunks/734-c407cb47e3fb7a59.js" },
      { revision: null, url: "/_next/static/chunks/780-38137a97f4edc459.js" },
      { revision: null, url: "/_next/static/chunks/868.71a887fa280dbdcb.js" },
      { revision: null, url: "/_next/static/chunks/987-bd20e7092490a4cf.js" },
      { revision: null, url: "/_next/static/chunks/998-df8a6be8d9e1b614.js" },
      {
        revision: null,
        url: "/_next/static/chunks/app/_not-found/page-62085d008327792f.js",
      },
      {
        revision: null,
        url: "/_next/static/chunks/app/cartoes/page-3830c189a6c42b20.js",
      },
      {
        revision: null,
        url: "/_next/static/chunks/app/categorias/page-f1a7c06a15773ba9.js",
      },
      {
        revision: null,
        url: "/_next/static/chunks/app/conectar-banco/callback/loading-10a239fde0ea4cfa.js",
      },
      {
        revision: null,
        url: "/_next/static/chunks/app/conectar-banco/callback/page-5b4b6d755cb9ce70.js",
      },
      {
        revision: null,
        url: "/_next/static/chunks/app/conectar-banco/page-ee74e93477ba4511.js",
      },
      {
        revision: null,
        url: "/_next/static/chunks/app/contas/page-a39a30a4c814d8cc.js",
      },
      {
        revision: null,
        url: "/_next/static/chunks/app/layout-a2cbaa79fba635e0.js",
      },
      {
        revision: null,
        url: "/_next/static/chunks/app/offline/page-c4860631f3ab90d2.js",
      },
      {
        revision: null,
        url: "/_next/static/chunks/app/page-f929b7a819afce6c.js",
      },
      {
        revision: null,
        url: "/_next/static/chunks/app/pix/page-e233e06eee865918.js",
      },
      {
        revision: null,
        url: "/_next/static/chunks/app/sign-in/%5B%5B...sign-in%5D%5D/page-542da3c69a9caf1d.js",
      },
      {
        revision: null,
        url: "/_next/static/chunks/app/sign-up/%5B%5B...sign-up%5D%5D/page-d2d5073eba80c325.js",
      },
      {
        revision: null,
        url: "/_next/static/chunks/app/welcome/page-22a4b8da928f656a.js",
      },
      {
        revision: null,
        url: "/_next/static/chunks/fd9d1056-4009f3b2f154813d.js",
      },
      {
        revision: null,
        url: "/_next/static/chunks/framework-00a8ba1a63cfdc9e.js",
      },
      {
        revision: null,
        url: "/_next/static/chunks/main-app-3d6c4c99d0912ca9.js",
      },
      { revision: null, url: "/_next/static/chunks/main-d22eb6645418f89f.js" },
      {
        revision: null,
        url: "/_next/static/chunks/pages/_app-15e2daefa259f0b5.js",
      },
      {
        revision: null,
        url: "/_next/static/chunks/pages/_error-28b803cb2479b966.js",
      },
      {
        revision: "846118c33b2c0e922d7b3a7676f81f6f",
        url: "/_next/static/chunks/polyfills-42372ed130431b0a.js",
      },
      {
        revision: null,
        url: "/_next/static/chunks/webpack-b5b7d07aa981cf74.js",
      },
      { revision: null, url: "/_next/static/css/9c940362bf6920af.css" },
      {
        revision: "befd9c0fdfa3d8a645d5f95717ed6420",
        url: "/_next/static/media/26a46d62cd723877-s.woff2",
      },
      {
        revision: "43828e14271c77b87e3ed582dbff9f74",
        url: "/_next/static/media/55c55f0601d81cf3-s.woff2",
      },
      {
        revision: "f0b86e7c24f455280b8df606b89af891",
        url: "/_next/static/media/581909926a08bbc8-s.woff2",
      },
      {
        revision: "621a07228c8ccbfd647918f1021b4868",
        url: "/_next/static/media/6d93bde91c0c2823-s.woff2",
      },
      {
        revision: "e360c61c5bd8d90639fd4503c829c2dc",
        url: "/_next/static/media/97e0cb1ae144a2a9-s.woff2",
      },
      {
        revision: "d4fe31e6a2aebc06b8d6e558c9141119",
        url: "/_next/static/media/a34f9d1faa5f3315-s.p.woff2",
      },
      {
        revision: "d54db44de5ccb18886ece2fda72bdfe0",
        url: "/_next/static/media/df0a9ae256c0569c-s.woff2",
      },
      {
        revision: "e1a44afe456863460c574785414492f6",
        url: "/_next/static/prCv6_HWqdjQCEu3K8XoP/_buildManifest.js",
      },
      {
        revision: "b6652df95db52feb4daf4eca35380933",
        url: "/_next/static/prCv6_HWqdjQCEu3K8XoP/_ssgManifest.js",
      },
    ],
    skipWaiting: !0,
    clientsClaim: !0,
    navigationPreload: !0,
    runtimeCaching: [
      {
        urlPattern: /^https:\/\/api\./i,
        handler: new N({
          networkTimeoutSeconds: 10,
          cacheName: "api-cache",
          matchOptions: { ignoreVary: !0 },
        }),
      },
      {
        urlPattern: /\.(js|css|png|jpg|jpeg|svg|gif|ico|woff2?)$/i,
        handler: new k({ cacheName: "static-assets" }),
      },
      {
        urlPattern: /\/$/,
        handler: new N({ cacheName: "pages", networkTimeoutSeconds: 5 }),
      },
      { urlPattern: /.*/, handler: new I({ cacheName: "others" }) },
    ],
  });
})();
