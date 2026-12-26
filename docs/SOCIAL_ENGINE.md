# Social Media Engine

Code: `backend/app/infra/engines/social.py`. Drafts → approval → publishing through each platform's **official API**.
No paid scheduler; Composio stays an optional extra, never required.

## Workflow and approval

| Step | Default |
|---|---|
| Ideas, platform texts, hashtags, image concept (`social.generate`, local/free model router) | automatic |
| Drafts, schedule proposal (next slots 8/12/19 h, Europe/Copenhagen) | automatic |
| **Publishing** (`social.publish`, HIGH) | needs your yes – "Godkend og udgiv" |
| Trusted automatic publishing | off; switch on per platform (Platforme og regler) |

Calendar columns: Kladder · Venter på dig · Planlagt · Udgivet · Fejlet.
Failures keep the draft untouched and record the error. A publication is unique per (post, platform) in the
database – a second approval never posts twice. If the platform may have received the request (timeout, 5xx after
sending) the publication becomes **uncertain**: never retried automatically, the user checks first.

## Platform facts (checked against the platforms' developer docs, December 2026)

| Platform | Official API | Account / access needed | Limits that matter | Cost |
|---|---|---|---|---|
| Facebook | Graph API `/{page-id}/feed`, `/photos` | Facebook **Page**, page token with `pages_manage_posts`; Meta App Review for anyone but you | not for personal profiles | free |
| Instagram | Graph API container → `media_publish` | Professional (business/creator) account; media must be at a **public URL** | daily API publishing cap (check `content_publishing_limit`); no text-only posts | free |
| LinkedIn | Posts API `/rest/posts` | your LinkedIn app with **Share on LinkedIn** (`w_member_social`, self-serve) | this version: text, links (with a card) and one image | free |
| YouTube | Data API v3 `videos.insert` (resumable) | Google login with `youtube.upload` | **unverified API projects upload as private** until audited; uploads have their own daily quota | free |
| TikTok | Content Posting API (Direct Post) | TikTok developer app | **unaudited apps: private (SELF_ONLY) only, max 5 posting users / 24 h** | free |
| Pinterest | API v5 `POST /v5/pins` | Business account | **Trial access: pins visible only to you**; Standard access needs a demo video | free |
| Google Business Profile | `mybusiness.googleapis.com/v4/…/localPosts` | Google must approve your Cloud project (form, ~14 days) | no sandbox | free |

JARVIS never works around these limits with browser automation.

## Connecting

* Facebook/Instagram/LinkedIn/TikTok/Pinterest: `POST /api/infra/social/accounts {platform, token, fields}`
  (token from the platform's developer tools; stored encrypted, never returned). Fields: `page_id`, `ig_user_id`,
  `author_urn` (`urn:li:person:…`), `board_id`.
* YouTube / Google Business Profile: use the Google login (connection kinds `social_youtube` /
  `social_google_business`), then set `location` (`accounts/…/locations/…`) for Business Profile.
* Media that platforms fetch themselves (Instagram, Facebook photos, Pinterest, Business Profile) needs a public
  HTTPS address: set `PUBLIC_API_URL=https://your-domain` (Caddy) – JARVIS then gives the platform a signed link that
  expires after 6 hours. Without it the task stops with an honest message.

## Analytics

`social.metrics`: YouTube statistics, Facebook reactions/comments/shares, Instagram likes/comments. Other platforms
report "not available" instead of a guess.
