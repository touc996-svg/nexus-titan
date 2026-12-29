# TITAN dedicated Neon staging and Render handoff

This patch does not change the 350-capability registry or the container release gate. It does not create a Render service. The existing local PostgreSQL/SQLite and private TLS profiles retain their restrictions.

## Mac staging

1. Open the existing free Neon project [nexus-titan-staging](https://console.neon.tech/app/projects/snowy-queen-99344789). Select branch staging, database titan_staging and turn pooling OFF in Connect.
2. Copy a direct connection URI for the admin, then one for the tenant runtime. Retain both in a private password manager; never paste them into chat, Git, shell history or screenshots.
3. Run `bash scripts/neon-staging.sh setup` and paste into the hidden prompts. Supply a distinct staging-only password (14–128 characters). The setup writes an encrypted key sentinel to the dedicated database and creates a synthetic engineer using the real application password and audit functions. It retains the fresh root key and runtime password in a local owner-only file under ~/.nexus-titan-neon-staging; keep a secure private backup. The admin password is not retained. Existing account/password/key mismatches fail closed.
4. If setup verified the encrypted sentinel but then stopped during runtime initialization, run `bash scripts/neon-staging.sh resume` to reuse the existing local key and runtime credential. This command does not use admin permissions or change the sentinel.
5. Run `bash scripts/neon-staging.sh start` and use http://127.0.0.1:8084. Sign in with tenant titan-staging, username staging-engineer and the password chosen above. Ctrl-C stops this instance. It does not replace the PostgreSQL workspace on 8083. Manager MFA and model worker remain separately governed; the new engineer is not a manager.

The dedicated profile verifies the actual Node PostgreSQL client TLS socket, CA and hostname; a Neon proxy may terminate TLS before the backend's pg_stat_ssl observation. No certificate or hostname verification is disabled. SCRAM-SHA-256-PLUS channel binding is required; the pinned pg driver must authenticate successfully using that mechanism. This mode uses the direct session, not transaction pooling. Startup requires the original tenant mapping, least-privilege role, metadata denial, append-only audit restrictions, forced RLS and encryption key sentinel. Staging health and login are not production acceptance.

## Render production handoff (blocked, no public service created)

- Preserve the final 350-capability branch and passing tests. Resolve all outstanding closeout holds and require the existing unfiltered image security gate to pass for the exact deploy artifact. No ignore flags, suppression or scan substitution.
- Build and scan the actual target architecture (including linux/amd64 if that is the Render target); a Mac ARM64 result cannot certify it. Record image digest, SBOM, gate output and independent security acceptance.
- Only then prepare a **separate** cloud runtime profile with verified direct database TLS, mandatory MFA, immutable tenant identity, RLS, managed secrets and production-specific origin/network fences. This private staging backend deliberately rejects NODE_ENV=production and non-loopback bind.
- A public Render web service would need a target-specific verified image, HTTPS, /health, a separately provisioned least-privilege runtime role/database and a tested startup/rollback plan. Keep admin credentials and local root keys out of Render. Do not auto-deploy an unscanned replacement digest.
- Keep local Ollama/Whisper unreachable from the public Internet; cloud media/model features must explicitly show unavailable unless separately connected to an approved provider. No paid resource is created or implied by this patch.

The five unresolved CVE closeout holds remain release blockers until verified vendor remediation or verified component removal. Staging uses synthetic data only and does not bypass the security gate.
