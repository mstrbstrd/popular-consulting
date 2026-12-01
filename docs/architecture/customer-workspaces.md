# Customer workspaces: invited beta

This is step 1 of the all-tools Popular Consulting membership: separate customer
accounts and isolated workspaces. Stripe, subscription entitlements, monthly
allowances, public registration, self-service account deletion and team accounts
are subsequent work. An invited account currently has access to the tools without
a subscription. Invite only deliberate beta participants while operating costs
are still borne by the owner.

## Invariants

| Forbidden state | Enforcing boundary |
| --- | --- |
| A new customer becomes an administrator | Roles come only from separate server allowlists, never token metadata or browser flags |
| An uninvited identity starts a session | Exact issuer/subject membership and the existing signed passkey proof are required |
| Removing an invitation leaves an old session authorized | Membership is checked on every server session read |
| A customer receives owner or another customer's saved work | Existing issuer/subject-derived durable ownership stays unchanged; browser draft keys are scoped |
| Switching accounts retains the previous workspace | Shell snapshots, assistant state and private invoice state are invalidated at the account boundary |
| A customer invokes the owner's shared calendar credential | Shared MCP calendar access is owner-only; customer Google connections are account-bound |
| An auth/store outage opens private tools | Existing fail-closed server guards remain in place |
| Enabling customers requires changing the owner's durable identity | Owner subject, saved-work hashes and legacy owner invoice draft remain unchanged |

`readAccountSession` serves customer tools. `readAdminSession` remains strictly
owner-only, including SMS consent administration. The session response preserves
the existing opaque user ID and returns `admin` or `customer`. Browser checks
control presentation only; server checks remain authoritative.

## Enroll a beta customer

1. Keep the existing owner subject and Auth0 passkey-proof Action unchanged.
2. Provision the invited person in the existing Auth0 database connection using
   the provider's supported invitation/enrollment flow. Arrange passkey enrollment
   and a backup credential before relying on the account. A password-only sign-in
   never opens the application. Do not turn public signups on to bypass this rule.
3. Copy the stable Auth0 `user_id`, not their email, into the server-only
   `AUTH_CUSTOMER_SUBJECTS` JSON array in the intended deployment environment.
   Example with fictional identities: `["auth0|beta-alice","auth0|beta-bob"]`.
   Leave `AUTH_ADMIN_SUBJECTS` unchanged. Duplicates, owner overlap, malformed
   values and more than 100 customers are rejected. The setting is also bounded
   to 4096 characters, so the practical limit depends on subject lengths.
4. Redeploy the environment so the configuration takes effect. An omitted setting
   or `[]` admits no customers and preserves the existing owner-only behavior.
5. Verify a real passkey login, fresh workspace, explicit save, logout and reopen.
   Verify a second customer cannot open the first account's IDs or drafts.

This code release does not configure Auth0, add production customers or send
invitations. Provider enrollment and recovery must be verified separately from
the local tests. Never publish real subject lists or credentials in Git.

## Storage and connections

Durable saved work, threads, model preferences and supported server-side tool
stores continue to use their existing authenticated account keys. No bulk data
migration or new database is required for this step.

Invoice drafts remain local to the browser. The sole administrator retains the
legacy invoice draft; customers use their own account-keyed drafts and blank
business details. Canvas local drafts are partitioned by account, while anonymous
public drawing remains a separate workspace. These keys prevent accidental
cross-account loading through the application; local browser storage is not
encryption or protection against someone controlling the same browser profile.

Google OAuth tokens remain encrypted and account-bound. Customers connect their
own Google accounts and use their primary calendar rather than the owner's global
calendar default. The legacy shared MCP calendar credential is restricted to the
owner until a genuinely per-account MCP connection model exists.

## Verification and rollback

Run lint, the complete Jest suite, `test:auth`, `test:saved-work`, `test:calendar`,
`test:sms-consent`, the production build and `scripts/verify-auth-ui.mjs`.
The browser smoke uses fictional sessions; it verifies the built customer UI and
separate drafts, not real Auth0 or hosting configuration. Authentication tests
independently exercise signed OIDC claims, role forgery, revocation and route guards.

To revoke a beta customer, remove their subject and redeploy. Existing sessions
then fail authorization without deleting saved work. To disable the beta, set
the customer list to `[]`. Rotate `AUTH_SESSION_EPOCH` if all sessions must be
invalidated. Reverting this release returns the app to owner-only access; retain
customer saved records and scoped browser drafts rather than deleting them.

### Implementation validation

The implementation was validated with Node 24: 278 Jest suites (2,997 tests),
129 authentication tests, 129 saved-work tests, 50 calendar/Gmail tests, lint and
production build passed. The built Chromium auth smoke passed 184 checks across
four viewport sizes and both themes, including customer A/B switching and draft
recovery. SMS tests passed seven cases; the disposable Redis integration case
was skipped because Redis was unavailable. Live Auth0 enrollment, production
configuration, provider OAuth verification and deployment were not exercised.
