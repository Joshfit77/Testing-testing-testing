# Email and domain runbook

Members receive sign-up confirmations and password resets by email. Supabase's built-in sender is for development
only: it sends a few emails an hour, from Supabase's domain. Production needs the app's own domain and an email
provider. Keep provider names, addresses and keys out of this public repository: put the provider name in the private
log, and secrets in the host.

## 1. Domain

1. Register the domain in the owner's name, with two-step sign-in on the registrar account and auto-renew on.
2. Point the web address at the host (the host's DNS instructions) and confirm HTTPS works.
3. Universal links: `APP_LINKS_DOMAIN` must match the domain, and the host must serve
   `/.well-known/apple-app-site-association` (`SECRET_NAME_INVENTORY.md`, the `APP_LINKS_DOMAIN` and `APPLE_TEAM_ID` rows).
4. Set `NEXT_PUBLIC_SITE_URL=https://<domain>` on the host.

## 2. Email sender (SMTP)

1. Choose a transactional email provider that supports SMTP and domain authentication.
2. Verify a sending subdomain, for example `mail.<domain>`, and add the DNS records it gives:
   - SPF;
   - DKIM;
   - a DMARC record, starting with `p=none` and a report address, then moving to `quarantine` once reports are clean.
3. In Supabase, Authentication, Emails, SMTP settings, enter the provider's host, port, user and password. Set the sender
   name "Narrow Gate Fitness" and an address on the verified subdomain.
4. Set the hourly email limit (Authentication, Rate limits) to launch volume. Staging's limit is too low for launch
   (`docs/audit-2026-11-14/security-billing.md`, O1). Raise the sign-in and sign-up limits the same way, because all
   sign-ins reach Supabase from the app server's addresses.

## 3. Auth addresses and templates

1. Authentication, URL configuration:
   - Site URL is `https://<domain>`;
   - Redirect URLs contain `https://<domain>/**` and nothing from staging or localhost.
2. Keep "Confirm email" on.
3. Templates (Confirm signup, Reset password, Change email address): plain wording with the app name, the link and a
   line saying to ignore the email if it was not you. Never add tracking pixels.
4. Add a support address the support runbook can use (closes the E-25a gap). The Privacy Policy's contact line needs it
   too (counsel).

## 4. Checks

- [ ] Sign up with a fresh address at each of three common mail providers. The confirmation arrives in the inbox (not
      spam) within a minute, and the link opens the app's domain.
- [ ] Password reset arrives, and its link opens the app's domain and lets you set a new password.
- [ ] The message headers show SPF, DKIM and DMARC as "pass" (use "show original" in the mail client).
- [ ] Ten sign-ups in a row from one network are not refused by the rate limit.
- [ ] Remove the test accounts afterwards (account deletion in the app).

## 5. Ongoing

- Read the DMARC reports for the first month, and the provider's bounce and complaint figures weekly.
- Renew the domain and check the DNS records when the provider or host changes.
