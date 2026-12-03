# Direct Source Home messaging

The header opens the full inbox. The product button opens an on-demand dialog for the
current supplier only; closing it unloads the chat. Inbox identities are verified
email accounts, not browser IDs or Shopify Liquid customer IDs. The buyer's Supabase PKCE
session uses a different cookie from the vendor portal. Reopening a listing attaches a new
snapshot to the next message; the unique conversation key is the buyer and vendor, not the product.

## Try it locally

Run `npm run messages:preview`, then open http://127.0.0.1:3411. Both ports (3410 and 3411)
must be free. Use the exact hostname, not localhost. The preview uses an in-memory PostgreSQL
engine, the real migration, the actual Next routes and a loopback-only Shopify/Auth fixture.
No live users, messages, Shopify writes, production database migrations or email delivery.
Stopping the preview clears its data. Only the synthetic accounts below work.

- Buyer: use `buyer@example.test` (or `buyer2@example.test`). Request a link, open
  http://127.0.0.1:3411/mail in the **same browser**, then follow the local verification link.
- Supplier: open http://127.0.0.1:3410/login, use `vendor@example.test` and password
  `preview-only`, then go to **Messages**. Use `vendor2@example.test` for the unrelated factory.
- Support administrator: send from http://127.0.0.1:3411/products/unmapped-chair and use
  `admin@example.test` / `preview-only` in a separate browser session at http://127.0.0.1:3410/admin/messages.
- Choose **New message** (envelope with a plus), search for **Sample Oak Furniture**, send
  a general enquiry, then try the two product links on the test shop home page.
- Run `npm run messages:test` for database permissions, pairing, read cursors and isolation.
  With the preview running, `npm run messages:test:browser` tests the storefront, authentication,
  two product attachments, vendor reply, isolation and the buyer's mobile view in local Chrome.

## Before deploying (not performed by local setup)

1. Review and apply `supabase/migrations/012_buyer_messages.sql` to staging first. It adds two
   private tables. Only the service role can execute the RPC. Set the existing Supabase credentials
   on the portal server, never in Liquid. Verify public email sign-ups are permitted and that new
   buyers receive **no vendor or admin profile** from any custom auth trigger.
2. Configure Supabase Auth email delivery and allow the redirect
   `https://vendors.directsourcehome.com/api/messages/buyer/access` (also allow its product
   query variant in the Auth redirect allow list). Use a PKCE-compatible confirmation email with
   the Supabase confirmation URL. Test a real link from the same browser. Set
   `MESSAGE_PORTAL_ORIGIN` and `MESSAGE_STOREFRONT_ORIGIN` if the two public origins differ
   from the production defaults. Keep inbox and storefront on the same parent domain for cookies.
3. In an unpublished copy of the theme, copy the two snippets, section and JSON template from
   this folder into the matching theme directories. Create a Shopify page with handle
   `messages` and assign template `page.messages`. Render
   `{% render 'dsh-messages-entry' %}` near the account link in both desktop and mobile headers.
   Replace the old inline product enquiry link with
   `{% render 'dsh-product-enquiry', product: product %}` beside the wholesale price button.
   Deploy the portal's `/messages?view=brand&product=...` support before enabling this snippet.
   On a factory collection page, optionally set the single-line text metafield
   `custom.portal_vendor_id` to its portal vendor UUID and render `dsh-contact-factory`.
   If using another portal domain, change the portal origin in the Liquid files too.
4. Ensure each public listing maps to one active portal vendor: the portal product's Shopify GID
   takes precedence; otherwise the storefront seller string must match one active
   `shopify_vendor_name` (or company name when unset). To receive enquiries for unmatched listings,
   apply `supabase/migrations/013_admin_support_inbox.sql` after 012 and bind the verified support
   administrator in the SQL Editor (substitute the intended account email below). Verify the
   returned ID. No row means there was no matching confirmed admin or the setting already exists;
   inspect it before changing an existing assignment.
   ```sql
   insert into public.app_settings (key,value)
   select 'message_support_admin_id',to_jsonb(p.id::text)
   from public.profiles p join auth.users u on u.id=p.id
   where p.role='admin' and u.email_confirmed_at is not null and lower(u.email)=lower('<admin email>')
   on conflict (key) do nothing returning value;
   ```
   Only that admin receives unmatched or ambiguous product enquiries at `/admin/messages`.
   The buyer sees the Shopify seller name, not a routing notice. Each buyer and seller
   has a separate conversation; a listing without a seller uses its title and product ID.
   A missing product or a failed Shopify lookup never creates a support thread.
5. Optional reply alerts: set server-only `MESSAGE_RESEND_API_KEY` and `MESSAGE_EMAIL_FROM`
   to a verified sender. Emails contain an authenticated inbox link, not message text or a
   login credential. Buyer reply alerts reuse a Resend idempotency key for the same brand and
   recipient throughout each UTC day. Vendor alerts are sent only for the first unread buyer
   message per conversation; further messages do not trigger alerts until the vendor catches up.
   Login emails are separate.
   The product dialog only advertises reply emails when both settings are present.
   In-app delivery does not depend on email. Failed notification attempts are
   logged; automatic email retries are not implemented.
6. Test two buyers and two suppliers on the unpublished theme before publishing. The local
   fixture is not a test of the real theme layout, real email deliverability or Supabase settings.
