# Security Review

**Audit scope:** FastGo workspace

**Status:** Repository-wide preliminary security review completed.

**Severity legend:**

- CRITICAL: Immediate, severe compromise risk
- HIGH: Likely exploitable issue with significant impact
- MEDIUM: Meaningful defense gap or limited-impact exposure
- LOW: Defensive improvement or low-impact issue

| # | Severity | File | Lines | Vulnerability | Confidence |
|---|----------|------|-------|---------------|------------|
| 1 | 🟠 HIGH | apps/api/src/app.ts | 293-300, 647-709 | Development password-reset and verification flows can return account-action URLs and tokens in API responses. | 10/10 |
| 2 | 🟡 MEDIUM | apps/api/.env | 1-17 | Live-looking credentials are stored in a workspace environment file and may be exposed by backups, logs, processes, or accidental sharing. | 10/10 |
| 3 | 🟡 MEDIUM | apps/api/package.json, package-lock.json, root package manifests | Dependency manifests | Dependency audit reports 31 advisories: 3 high and 28 moderate. | 10/10 |
| 4 | 🟡 MEDIUM | apps/api/src/app.ts | API middleware | No explicit application-level security-header or CORS allowlist policy was confirmed. | 8/10 |
| 5 | 🟡 MEDIUM | apps/api/src/mongo.ts | 116-145 | Missing admin environment variables fall back to randomizing existing admin password hashes in development, so local deployment configuration must be explicit. | 8/10 |

## Confirmed Positive Controls

- Passwords use salted Node.js `scrypt` and timing-safe verification.
- JWT validation includes expiry and authentication-version checks.
- Admin and partner routes use server-side role middleware.
- Support uploads use image MIME restrictions and a 4 MB decoded-size limit.
- MongoDB data access uses parameterized MongoDB operations.
- No confirmed unsafe SQL, shell, or public static-backup exposure sink was found.

## Immediate Recommendations

1. Rotate the active admin credential and JWT signing secret.
2. Revoke existing sessions and invalidate auth tokens after rotating the JWT secret.
3. Never return verification or password-reset URLs or tokens from API responses.
4. Disable development email previews for externally reachable deployments and require SMTP in production.
5. Add `.env` and `.env.*` exclusions to `.gitignore`, while keeping a non-secret `.env.example`.
6. Add an explicit CORS origin allowlist and security headers, including CSP, `X-Content-Type-Options`, `Referrer-Policy`, and frame protection.
7. Upgrade vulnerable dependencies and remove unused packages.
8. Store runtime secrets in a secret manager or protected deployment environment.

## Git and Secret-History Result

No Git repository or Git history was present in the inspected workspace, so a Git leak scan and commit could not be performed. The workspace should be initialized as a Git repository with appropriate ignore rules before source sharing or deployment.
