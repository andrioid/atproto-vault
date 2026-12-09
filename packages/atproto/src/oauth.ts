/**
 * ATProto OAuth sign-in for public clients such as the browser extension
 * (RFC 008). The caller opens the authorization URL (for example with
 * `identity.launchWebAuthFlow`) and hands back the redirect URL.
 */
import {
  CompositeDidDocumentResolver,
  CompositeHandleResolver,
  DohJsonHandleResolver,
  type HandleResolver,
  LocalActorResolver,
  PlcDidDocumentResolver,
  WellKnownHandleResolver,
  XrpcHandleResolver,
} from "@atcute/identity-resolver";
import type { ActorIdentifier, Did } from "@atcute/lexicons";
import {
  OAuthClient,
  type OAuthSession,
  type StoredSession,
  type StoredState,
} from "@atcute/oauth-node-client";
import { PdsError } from "./key-store.ts";
import { OAUTH_SCOPE } from "./scope.ts";
import type { PdsSession } from "./session.ts";

/**
 * Persistent storage for OAuth sessions, holding JSON strings. The extension
 * supplies one that encrypts under the vault (RFC 008).
 */
export interface SessionStorage {
  readonly get: (key: string) => Promise<string | undefined>;
  readonly set: (key: string, value: string) => Promise<void>;
  readonly delete: (key: string) => Promise<void>;
}

/**
 * How handles become DIDs (RFC 008). Production looks the handle up itself,
 * with DNS TXT over DNS-over-HTTPS and HTTPS `/.well-known/atproto-did`, so
 * no ATProto service learns who is signing in.
 */
export type HandleResolution =
  | {
      readonly method: "dns-and-https";
      /** A DNS-over-HTTPS JSON endpoint, such as Cloudflare's. */
      readonly dohUrl: string;
    }
  | {
      /** DEVELOPMENT: ask a service, such as the local PDS. */
      readonly method: "xrpc";
      readonly serviceUrl: string;
    };

const handleResolver = (resolution: HandleResolution): HandleResolver =>
  resolution.method === "xrpc"
    ? new XrpcHandleResolver({ serviceUrl: resolution.serviceUrl })
    : new CompositeHandleResolver({
        methods: {
          dns: new DohJsonHandleResolver({ dohUrl: resolution.dohUrl }),
          http: new WellKnownHandleResolver(),
        },
      });

export interface OAuthConfig {
  /** URL of the client metadata document. */
  readonly clientId: string;
  /** Redirect URI registered in the client metadata. */
  readonly redirectUri: string;
  /** PLC directory used to resolve `did:plc` identities. */
  readonly plcUrl: string;
  readonly handles: HandleResolution;
  readonly sessions: SessionStorage;
  /**
   * DEVELOPMENT ONLY: accept `http:` authorization servers, as the local PDS
   * uses. Production builds must never set this.
   */
  readonly allowHttpForDevelopment?: boolean;
}

export interface OAuth {
  /** Starts sign-in for a handle or DID; resolves to the authorization URL. */
  readonly beginSignIn: (identifier: string) => Promise<string>;
  /** Completes sign-in from the redirect URL the browser was sent to. */
  readonly finishSignIn: (redirectUrl: string) => Promise<PdsSession>;
  /** Restores a stored session, refreshing its tokens if needed. */
  readonly restore: (did: string) => Promise<PdsSession>;
  /** Revokes and forgets a session. */
  readonly signOut: (did: string) => Promise<void>;
}

const isStoredSession = (value: unknown): value is StoredSession =>
  typeof value === "object" &&
  value !== null &&
  "dpopKey" in value &&
  "authMethod" in value &&
  "tokenSet" in value;

const parseSession = (text: string): StoredSession | undefined => {
  const parsed: unknown = JSON.parse(text);
  return isStoredSession(parsed) ? parsed : undefined;
};

/** Adapts string storage to atcute's session store. */
const sessionStore = (storage: SessionStorage) => ({
  get: async (key: string): Promise<StoredSession | undefined> => {
    const text = await storage.get(key);
    return text === undefined ? undefined : parseSession(text);
  },
  set: (key: string, value: StoredSession): Promise<void> =>
    storage.set(key, JSON.stringify(value)),
  delete: (key: string): Promise<void> => storage.delete(key),
  clear: (): Promise<void> => Promise.resolve(),
});

/** Authorization states live only in memory: a flow completes in one sitting. */
const memoryStateStore = () => {
  const states = new Map<string, StoredState>();
  return {
    get: (key: string): StoredState | undefined => states.get(key),
    set: (key: string, value: StoredState): void => {
      states.set(key, value);
    },
    delete: (key: string): void => {
      states.delete(key);
    },
    clear: (): void => {
      states.clear();
    },
  };
};

/**
 * DEVELOPMENT ONLY. atcute doesn't expose `allowHttp` on the public client,
 * so set it on the internal resolvers (verified against @atcute/oauth-node-client 3.0.0).
 */
const allowHttp = (client: OAuthClient): void => {
  const resolver: unknown = Reflect.get(client, "resolver");
  if (typeof resolver !== "object" || resolver === null) {
    throw new PdsError("atcute internals changed: no resolver");
  }
  for (const name of ["protectedResourceResolver", "authorizationServerResolver"]) {
    const target: unknown = Reflect.get(resolver, name);
    if (typeof target !== "object" || target === null || !("allowHttp" in target)) {
      throw new PdsError(`atcute internals changed: no ${name}.allowHttp`);
    }
    Reflect.set(target, "allowHttp", true);
  }
};

const isDid = (value: string): value is Did => /^did:[a-z]+:[\w.%:-]+$/u.test(value);

const isActorIdentifier = (value: string): value is ActorIdentifier =>
  isDid(value) || /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/iu.test(value);

const asDid = (did: string): Did => {
  if (!isDid(did)) {
    throw new PdsError(`Not a DID: ${did}`);
  }
  return did;
};

const toSession = (session: OAuthSession): PdsSession => ({
  did: session.did,
  handle: (pathname, init) => session.handle(pathname, init),
});

export const createOAuth = (config: OAuthConfig): OAuth => {
  const client = new OAuthClient({
    metadata: {
      client_id: config.clientId,
      redirect_uris: [config.redirectUri],
      scope: OAUTH_SCOPE,
    },
    stores: { sessions: sessionStore(config.sessions), states: memoryStateStore() },
    actorResolver: new LocalActorResolver({
      handleResolver: handleResolver(config.handles),
      didDocumentResolver: new CompositeDidDocumentResolver({
        methods: { plc: new PlcDidDocumentResolver({ apiUrl: config.plcUrl }) },
      }),
    }),
  });
  if (config.allowHttpForDevelopment === true) {
    allowHttp(client);
  }

  return {
    beginSignIn: async (identifier) => {
      if (!isActorIdentifier(identifier)) {
        throw new PdsError(`Not a handle or DID: ${identifier}`);
      }
      const { url } = await client.authorize({
        target: { type: "account", identifier },
        scope: OAUTH_SCOPE,
      });
      return url.toString();
    },
    finishSignIn: async (redirectUrl) => {
      const { session } = await client.callback(new URL(redirectUrl).searchParams);
      return toSession(session);
    },
    restore: async (did) => toSession(await client.restore(asDid(did))),
    signOut: async (did) => {
      await client.revoke(asDid(did));
    },
  };
};
