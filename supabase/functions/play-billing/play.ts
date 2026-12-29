// What Google Play answers about a subscription, turned into what Sun stores.
// Plain TypeScript, no Deno, so vitest can read it.

export const PACKAGE_NAME = 'com.kodaapps.sun';
/** The subscription created in Play Console. The app buys the same id (SunBillingPlugin.java). */
export const PRODUCT_ID = 'sun_personal';

interface Identifiers {
  obfuscatedExternalAccountId?: string;
}

/** The parts Sun reads of purchases.subscriptionsv2. */
export interface GoogleSubscription {
  subscriptionState?: string;
  acknowledgementState?: string;
  linkedPurchaseToken?: string;
  testPurchase?: object;
  externalAccountIdentifiers?: Identifiers;
  /** Set when the person subscribed again from Google Play, outside Sun. */
  outOfAppPurchaseContext?: { expiredExternalAccountIdentifiers?: Identifiers };
  lineItems?: {
    productId?: string;
    expiryTime?: string;
    autoRenewingPlan?: { autoRenewEnabled?: boolean };
  }[];
}

export interface SubscriptionRow {
  state: string;
  expiresAt: string | null;
  autoRenewing: boolean;
  test: boolean;
  acknowledged: boolean;
  linkedToken: string | null;
  /** Google says this very Sun account bought it. */
  verified: boolean;
}

export type ReadResult =
  { ok: true; row: SubscriptionRow } | { ok: false; error: 'INVALID_PURCHASE' | 'OTHER_ACCOUNT' };

/** Confirming a purchase tells Google it was delivered; without it Google refunds in 3 days. */
export const isDelivered = (row: SubscriptionRow) =>
  ['ACTIVE', 'IN_GRACE_PERIOD', 'CANCELED'].includes(row.state);

export function readSubscription(purchase: GoogleSubscription, accountHash: string): ReadResult {
  const item = purchase.lineItems?.find((line) => line.productId === PRODUCT_ID);
  if (!item || !purchase.subscriptionState) return { ok: false, error: 'INVALID_PURCHASE' };
  const buyer =
    purchase.externalAccountIdentifiers?.obfuscatedExternalAccountId ||
    purchase.outOfAppPurchaseContext?.expiredExternalAccountIdentifiers
      ?.obfuscatedExternalAccountId;
  if (buyer && buyer !== accountHash) return { ok: false, error: 'OTHER_ACCOUNT' };
  return {
    ok: true,
    row: {
      state: purchase.subscriptionState.replace(/^SUBSCRIPTION_STATE_/, ''),
      expiresAt: item.expiryTime ?? null,
      autoRenewing: item.autoRenewingPlan?.autoRenewEnabled === true,
      test: purchase.testPurchase !== undefined,
      acknowledged: purchase.acknowledgementState === 'ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED',
      linkedToken: purchase.linkedPurchaseToken ?? null,
      verified: Boolean(buyer),
    },
  };
}

/** The same value the app sends to Google Play with the purchase (personalPlan.ts). */
export async function accountHashOf(userId: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(userId));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

const base64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

export interface ServiceAccount {
  client_email: string;
  private_key: string;
}

/** The signed request a Google service account trades for an access token. */
export async function signedAssertion(account: ServiceAccount, nowSeconds: number) {
  const part = (value: object) => base64Url(new TextEncoder().encode(JSON.stringify(value)));
  const body = `${part({ alg: 'RS256', typ: 'JWT' })}.${part({
    iss: account.client_email,
    scope: 'https://www.googleapis.com/auth/androidpublisher',
    aud: 'https://oauth2.googleapis.com/token',
    iat: nowSeconds,
    exp: nowSeconds + 3600,
  })}`;
  const der = Uint8Array.from(
    atob(account.private_key.replace(/-----[^-]+-----/g, '').replace(/\s/g, '')),
    (c) => c.charCodeAt(0),
  );
  const algorithm = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
  const key = await crypto.subtle.importKey('pkcs8', der, algorithm, false, ['sign']);
  const signature = await crypto.subtle.sign(algorithm.name, key, new TextEncoder().encode(body));
  return `${body}.${base64Url(new Uint8Array(signature))}`;
}
