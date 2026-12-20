import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as jwt from 'jsonwebtoken';
import * as crypto from 'node:crypto';

// SHA-256 fingerprints of Apple's known root CAs used for
// App Store Server Notifications (v2 / StoreKit 2).
// Source: https://www.apple.com/certificateauthority/
// Format: colon-separated uppercase hex as returned by Node.js X509Certificate.fingerprint256.
// Verify with: openssl x509 -in AppleRootCA-G3.cer -inform DER -fingerprint -sha256
//   Apple Root CA - G3: 63:34:3A:BF:...
//   Apple Root CA:      B0:B1:73:0E:...
const APPLE_ROOT_CA_FINGERPRINTS = new Set([
    // Apple Root CA - G3
    '63:34:3A:BF:B8:9A:6A:03:EB:B5:7E:9B:3F:5F:A7:BE:7C:4F:5C:75:6F:30:17:B3:A8:C4:88:C3:65:3E:91:79',
    // Apple Root CA
    'B0:B1:73:0E:CB:C7:FF:45:05:14:2C:49:F1:29:5E:6E:DA:6B:CA:ED:7E:2C:68:C5:BE:91:B5:A1:10:01:F0:24',
]);

/**
 * Dựng lại PEM của file .p8: ô env trên Coolify làm mất xuống dòng (hoặc giữ
 * dạng "\n"), khi đó thư viện ký không đọc được key.
 */
function normalizePem(value: string): string {
    const body = value
        .replace(/\\n/g, '\n')
        .replace(/-----[^-]+-----/g, '')
        .replace(/\s+/g, '');
    if (!body) return '';
    return `-----BEGIN PRIVATE KEY-----\n${body.match(/.{1,64}/g)!.join('\n')}\n-----END PRIVATE KEY-----\n`;
}

/**
 * Verification result the service layer consumes. Backed by App Store Server
 * API V2 — server-to-server lookup of a transactionId returns a JWS-signed
 * payload that we decode for the canonical productId / bundleId / ownership
 * fields.
 */
export interface AppleIapVerifyResult {
    valid: boolean;
    productId?: string;
    transactionId?: string;
    originalTransactionId?: string;
    environment?: 'Sandbox' | 'Production' | string;
    appAccountToken?: string;
    raw?: unknown;
    error?: string;
}

@Injectable()
export class AppleIapProvider {
    private readonly logger = new Logger(AppleIapProvider.name);
    private readonly bundleId: string;
    private readonly keyId: string;
    private readonly issuerId: string;
    private readonly privateKey: string;
    private readonly useSandbox: boolean;

    private cachedToken: { token: string; expiresAt: number } | null = null;

    constructor(private config: ConfigService) {
        this.bundleId = this.config.get<string>('APPLE_IAP_BUNDLE_ID') || '';
        this.keyId = this.config.get<string>('APPLE_IAP_KEY_ID') || '';
        this.issuerId = this.config.get<string>('APPLE_IAP_ISSUER_ID') || '';
        this.privateKey = normalizePem(this.config.get<string>('APPLE_IAP_PRIVATE_KEY') || '');
        this.useSandbox = this.config.get<string>('APPLE_IAP_SANDBOX') === 'true';
    }

    isConfigured(): boolean {
        return !!(this.bundleId && this.keyId && this.issuerId && this.privateKey);
    }

    /**
     * Môi trường cần hỏi, theo thứ tự. Apple duyệt app (và TestFlight) mua bằng
     * sandbox trên chính server production, nên production phải thử cả hai.
     */
    private get apiBases(): string[] {
        const sandbox = 'https://api.storekit-sandbox.itunes.apple.com';
        return this.useSandbox ? [sandbox] : ['https://api.storekit.itunes.apple.com', sandbox];
    }

    /** Mint App Store Server API JWT bearer (ES256, ≤1h, cached). */
    private signBearer(): string {
        const now = Date.now();
        if (this.cachedToken && this.cachedToken.expiresAt > now + 60_000) {
            return this.cachedToken.token;
        }
        const iat = Math.floor(now / 1000);
        const exp = iat + 30 * 60;
        const token = jwt.sign(
            { iss: this.issuerId, iat, exp, aud: 'appstoreconnect-v1', bid: this.bundleId },
            this.privateKey,
            { algorithm: 'ES256', header: { alg: 'ES256', kid: this.keyId, typ: 'JWT' } as any },
        );
        this.cachedToken = { token, expiresAt: exp * 1000 };
        return token;
    }

    /**
     * Decode a JWS payload WITHOUT signature verification. Safe here because
     * we obtained the JWS via authenticated HTTPS call to Apple's own API —
     * TLS guarantees the response's integrity. For mobile-supplied receipts
     * (StoreKit 2 client-side flow) the signature MUST be verified against
     * Apple's x5c chain; that path is not currently used.
     */
    private decodeJwsPayload(jws: string): any {
        const parts = jws.split('.');
        if (parts.length !== 3) throw new Error('Malformed JWS');
        const payload = parts[1].replace(/-/g, '+').replace(/_/g, '/');
        const padded = payload + '='.repeat((4 - (payload.length % 4)) % 4);
        return JSON.parse(Buffer.from(padded, 'base64').toString('utf8'));
    }

    /** Convert a base64-encoded DER certificate to PEM format. */
    private derToPem(derB64: string): string {
        const lines = derB64.match(/.{1,64}/g)?.join('\n') ?? derB64;
        return `-----BEGIN CERTIFICATE-----\n${lines}\n-----END CERTIFICATE-----`;
    }

    /**
     * Verify a JWS signed by Apple using the embedded x5c certificate chain,
     * then decode and return the payload. Used for webhook signedPayload where
     * the message originates from the network and must be cryptographically
     * authenticated before we act on it.
     */
    private verifyAndDecodeJws(jws: string): any {
        const b64 = (s: string) => s.replace(/-/g, '+').replace(/_/g, '/');

        const parts = jws.split('.');
        if (parts.length !== 3) throw new Error('Malformed JWS');
        const [headerB64, , ] = parts;

        // Decode header to get x5c chain
        const headerJson = Buffer.from(b64(headerB64), 'base64').toString('utf8');
        const header = JSON.parse(headerJson);
        const x5c: string[] | undefined = header.x5c;
        // Chuỗi chuẩn của Apple: leaf + intermediate (WWDR) + root. Đúng 3 chứng chỉ.
        if (!x5c || x5c.length !== 3) {
            throw new Error('JWS x5c phải có đúng 3 chứng chỉ (leaf, intermediate, root)');
        }

        // Build X509Certificate objects from DER (base64-encoded in x5c)
        const certs = x5c.map((derB64) => new crypto.X509Certificate(this.derToPem(derB64)));

        // Chỉ có Apple cấp được chứng chỉ mang OID riêng: leaf 1.2.840.113635.100.6.11.1 (ký App Store)
        // và intermediate 1.2.840.113635.100.6.2.1 (WWDR). Thiếu bước này thì bất kỳ ai có tài khoản
        // Apple Developer (chuỗi tới cùng root) tự dựng được leaf giả và ký thông báo REFUND.
        const OID_LEAF = Buffer.from('2a864886f76364060b01', 'hex');
        const OID_INTERMEDIATE = Buffer.from('2a864886f76364060201', 'hex');
        if (!certs[0].raw.includes(OID_LEAF) || certs[0].ca) {
            throw new Error('x5c leaf không phải chứng chỉ ký App Store của Apple');
        }
        if (!certs[1].raw.includes(OID_INTERMEDIATE) || !certs[1].ca) {
            throw new Error('x5c intermediate không phải CA trung gian của Apple');
        }

        // Verify every cert is currently valid (prevents replay with expired chains)
        const now = new Date();
        for (let i = 0; i < certs.length; i++) {
            if (now < new Date(certs[i].validFrom) || now > new Date(certs[i].validTo)) {
                throw new Error(`x5c cert at index ${i} is expired or not yet valid`);
            }
        }

        // Verify the chain: each cert must be signed by the next one
        for (let i = 0; i < certs.length - 1; i++) {
            if (!certs[i].verify(certs[i + 1].publicKey)) {
                throw new Error(`x5c chain verification failed at index ${i}`);
            }
        }

        // Root must be self-signed (prevents intermediate-only chains)
        const root = certs[certs.length - 1];
        if (!root.verify(root.publicKey)) {
            throw new Error('x5c root cert is not self-signed');
        }

        // Pin root to known Apple root CA SHA-256 fingerprints (cryptographically bound to public key)
        const rootFp = root.fingerprint256;
        if (!APPLE_ROOT_CA_FINGERPRINTS.has(rootFp)) {
            throw new Error(`x5c root cert fingerprint not in Apple root CA allowlist: ${rootFp}`);
        }

        // Extract the leaf cert's public key and use it to verify the JWS signature
        const leafPublicKeyPem = certs[0].publicKey.export({ format: 'pem', type: 'spki' }) as string;
        return jwt.verify(jws, leafPublicKeyPem, { algorithms: ['ES256'] });
    }

    /** Decode the OUTER signedPayload of an App Store Server Notification V2. */
    decodeNotificationPayload(signedPayload: string): any {
        return this.verifyAndDecodeJws(signedPayload);
    }

    /**
     * Verify a one-shot consumable purchase by looking up the transactionId on
     * App Store Server API V2. Returns the canonical product fields decoded
     * from Apple's JWS response.
     */
    async verifyPurchase(input: {
        productId: string;
        transactionId: string;
        receipt: string;
    }): Promise<AppleIapVerifyResult> {
        if (!this.isConfigured()) {
            this.logger.warn('Apple IAP verifyPurchase called but provider is not configured');
            return {
                valid: false,
                error: 'Apple IAP integration is not configured on this server. Set APPLE_IAP_BUNDLE_ID, APPLE_IAP_KEY_ID, APPLE_IAP_ISSUER_ID, APPLE_IAP_PRIVATE_KEY (and APPLE_IAP_SANDBOX=true in dev).',
            };
        }

        try {
            const bearer = this.signBearer();
            const path = `/inApps/v1/transactions/${encodeURIComponent(input.transactionId)}`;
            const lookup = (base: string) =>
                fetch(`${base}${path}`, { headers: { Authorization: `Bearer ${bearer}` } });
            const [primary, fallback] = this.apiBases;
            let res = await lookup(primary);
            // 404: giao dịch thuộc môi trường kia. 401: production từ chối app
            // chưa phát hành lên App Store. Key sai thì sandbox cũng trả 401.
            if (fallback && (res.status === 404 || res.status === 401)) {
                this.logger.log(`Apple lookup HTTP ${res.status} ở production, thử sandbox`);
                res = await lookup(fallback);
            }
            if (!res.ok) {
                const body = await res.text();
                this.logger.warn(`Apple lookup HTTP ${res.status}: ${body.slice(0, 200)}`);
                return { valid: false, error: `Apple lookup HTTP ${res.status}` };
            }
            const data = (await res.json()) as { signedTransactionInfo?: string };
            if (!data.signedTransactionInfo) {
                return { valid: false, error: 'Apple response missing signedTransactionInfo' };
            }
            const payload = this.decodeJwsPayload(data.signedTransactionInfo);

            if (payload.bundleId !== this.bundleId) {
                return { valid: false, error: `Bundle id mismatch (expected ${this.bundleId}, got ${payload.bundleId})` };
            }
            if (payload.productId !== input.productId) {
                return { valid: false, error: `Product id mismatch (expected ${input.productId}, got ${payload.productId})` };
            }
            if (payload.inAppOwnershipType && payload.inAppOwnershipType !== 'PURCHASED') {
                return { valid: false, error: `Ownership: ${payload.inAppOwnershipType}` };
            }
            if (payload.revocationDate) {
                return { valid: false, error: 'Giao dịch đã được Apple hoàn tiền' };
            }
            return {
                valid: true,
                productId: payload.productId,
                transactionId: String(payload.transactionId),
                originalTransactionId: String(payload.originalTransactionId ?? payload.transactionId),
                environment: payload.environment,
                appAccountToken: payload.appAccountToken,
                raw: payload,
            };
        } catch (e: any) {
            this.logger.error(`Apple verify exception: ${e?.message ?? e}`);
            return { valid: false, error: `Apple verify exception: ${e?.message ?? e}` };
        }
    }
}
