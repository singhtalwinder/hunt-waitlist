# Hunt - Supabase Email Templates

Nook’s letter layout, Hunt styling. Copy the **Subject** and the HTML **Body** into each template under **Authentication → Email Templates**.

Signup and password reset both use a 6-digit code (`{{ .Token }}`). Keep those two in sync with the app.

| Template | Subject |
|---|---|
| Confirm signup | `Your Hunt code: {{ .Token }}` |
| Reset Password | `Your Hunt password reset code: {{ .Token }}` |
| Magic Link | `Your Hunt sign-in code: {{ .Token }}` |
| Invite user | `You're invited to Hunt` |
| Change Email Address | `Confirm your new Hunt email: {{ .Token }}` |

Sender (SMTP Settings): name `Hunt`, email `no-reply@hunt.careers`.

---

## 1. Confirm signup

**Subject:** `Your Hunt code: {{ .Token }}`

```html
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="light dark">
  <meta name="supported-color-schemes" content="light dark">
  <style>
    :root { color-scheme: light dark; }
    @media (prefers-color-scheme: dark) {
      .email-body { background-color: #1c1917 !important; }
      .email-content { background-color: #1c1917 !important; }
      .email-text { color: #e7e5e4 !important; }
      .email-muted { color: #a8a29e !important; }
      .email-footer { color: #a8a29e !important; border-top-color: #44403c !important; }
      .email-link { color: #fdba74 !important; }
      .otp-code { background-color: #292524 !important; border-color: #44403c !important; }
      .otp-digit { color: #ffffff !important; }
      .wordmark { color: #ffffff !important; }
    }
    @media only screen and (max-width: 600px) {
      .email-body { background-color: #ffffff !important; }
      .email-wrapper { padding: 0 !important; }
      .email-content { border-radius: 0 !important; }
    }
    @media only screen and (max-width: 600px) and (prefers-color-scheme: dark) {
      .email-body { background-color: #1c1917 !important; }
    }
  </style>
</head>
<body class="email-body" style="margin: 0; padding: 0; background-color: #f6f6f4; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
    <tr>
      <td align="center" class="email-wrapper" style="padding: 40px 0;">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" class="email-content" style="background-color: #ffffff; border-radius: 14px; overflow: hidden;">
          <tr>
            <td style="padding: 28px 20% 0 20%;">
              <table role="presentation" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td style="vertical-align: middle; padding-right: 10px;">
                    <img src="https://hunt.careers/paper.png" alt="Hunt" width="26" height="26" style="display: block; border: 0;">
                  </td>
                  <td style="vertical-align: middle;">
                    <span class="wordmark" style="font-size: 20px; font-weight: 700; letter-spacing: -0.02em; color: #111111;">hunt<span style="color: #FF4500;">.</span></span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding: 32px 20% 40px 20%;">
              <p class="email-text" style="color: #111111; font-size: 16px; line-height: 1.6; margin: 0 0 16px 0;">
                Hi,
              </p>
              <p class="email-text" style="color: #111111; font-size: 16px; line-height: 1.6; margin: 0 0 16px 0;">
                Welcome to Hunt. Enter this code to confirm your email:
              </p>
              <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin: 0 auto 24px auto;">
                <tr>
                  <td class="otp-code" style="background-color: #f6f6f4; border: 1px solid #e7e5e4; border-radius: 10px; padding: 14px 24px;">
                    <span class="otp-digit" style="font-family: 'SF Mono', Monaco, 'Courier New', monospace; font-size: 22px; font-weight: 600; letter-spacing: 6px; color: #111111;">{{ .Token }}</span>
                  </td>
                </tr>
              </table>
              <p class="email-muted" style="color: #78716c; font-size: 14px; line-height: 1.6; margin: 0 0 24px 0; text-align: center;">
                This code expires in 1 hour.
              </p>
              <p class="email-muted" style="color: #78716c; font-size: 14px; line-height: 1.6; margin: 0;">
                If you didn’t sign up for Hunt, you can ignore this.
              </p>
              <p class="email-text" style="color: #111111; font-size: 16px; line-height: 1.6; margin: 24px 0 0 0;">
                Talk soon,<br>Tal
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding: 0 20% 32px 20%;">
              <p class="email-muted" style="color: #a8a29e; font-size: 14px; line-height: 1.6; margin: 0; font-style: italic;">
                P.S. Most people don’t get ghosted because they’re unqualified. They get ghosted because they applied to a job they were never going to get. Hunt exists so you don’t.
              </p>
            </td>
          </tr>
          <tr>
            <td class="email-footer" style="padding: 24px 20%; border-top: 1px solid #e7e5e4;">
              <p style="color: #a8a29e; font-size: 12px; line-height: 1.5; margin: 0;">
                © 2026 Hunt. Apply where you’ll actually get hired.<br>
                <a href="https://hunt.careers" class="email-link" style="color: #78716c; text-decoration: none;">hunt.careers</a>
                ·
                <a href="mailto:support@hunt.careers" class="email-link" style="color: #78716c; text-decoration: none;">support@hunt.careers</a>
                ·
                <a href="https://x.com/talwinderbuilds" class="email-link" style="color: #78716c; text-decoration: none;">@talwinderbuilds</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
```

---

## 2. Reset Password

**Subject:** `Your Hunt password reset code: {{ .Token }}`

```html
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="light dark">
  <meta name="supported-color-schemes" content="light dark">
  <style>
    :root { color-scheme: light dark; }
    @media (prefers-color-scheme: dark) {
      .email-body { background-color: #1c1917 !important; }
      .email-content { background-color: #1c1917 !important; }
      .email-text { color: #e7e5e4 !important; }
      .email-muted { color: #a8a29e !important; }
      .email-footer { color: #a8a29e !important; border-top-color: #44403c !important; }
      .email-link { color: #fdba74 !important; }
      .otp-code { background-color: #292524 !important; border-color: #44403c !important; }
      .otp-digit { color: #ffffff !important; }
      .wordmark { color: #ffffff !important; }
    }
    @media only screen and (max-width: 600px) {
      .email-body { background-color: #ffffff !important; }
      .email-wrapper { padding: 0 !important; }
      .email-content { border-radius: 0 !important; }
    }
    @media only screen and (max-width: 600px) and (prefers-color-scheme: dark) {
      .email-body { background-color: #1c1917 !important; }
    }
  </style>
</head>
<body class="email-body" style="margin: 0; padding: 0; background-color: #f6f6f4; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
    <tr>
      <td align="center" class="email-wrapper" style="padding: 40px 0;">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" class="email-content" style="background-color: #ffffff; border-radius: 14px; overflow: hidden;">
          <tr>
            <td style="padding: 28px 20% 0 20%;">
              <table role="presentation" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td style="vertical-align: middle; padding-right: 10px;">
                    <img src="https://hunt.careers/paper.png" alt="Hunt" width="26" height="26" style="display: block; border: 0;">
                  </td>
                  <td style="vertical-align: middle;">
                    <span class="wordmark" style="font-size: 20px; font-weight: 700; letter-spacing: -0.02em; color: #111111;">hunt<span style="color: #FF4500;">.</span></span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding: 32px 20% 40px 20%;">
              <p class="email-text" style="color: #111111; font-size: 16px; line-height: 1.6; margin: 0 0 16px 0;">
                Hi,
              </p>
              <p class="email-text" style="color: #111111; font-size: 16px; line-height: 1.6; margin: 0 0 24px 0;">
                Enter this code to reset your Hunt password:
              </p>
              <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin: 0 auto 24px auto;">
                <tr>
                  <td class="otp-code" style="background-color: #f6f6f4; border: 1px solid #e7e5e4; border-radius: 10px; padding: 14px 24px;">
                    <span class="otp-digit" style="font-family: 'SF Mono', Monaco, 'Courier New', monospace; font-size: 22px; font-weight: 600; letter-spacing: 6px; color: #111111;">{{ .Token }}</span>
                  </td>
                </tr>
              </table>
              <p class="email-muted" style="color: #78716c; font-size: 14px; line-height: 1.6; margin: 0 0 24px 0; text-align: center;">
                This code expires in 1 hour.
              </p>
              <p class="email-muted" style="color: #78716c; font-size: 14px; line-height: 1.6; margin: 0;">
                If you didn’t request this, you can ignore it. Your password stays the same.
              </p>
              <p class="email-text" style="color: #111111; font-size: 16px; line-height: 1.6; margin: 24px 0 0 0;">
                Tal
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding: 0 20% 32px 20%;">
              <p class="email-muted" style="color: #a8a29e; font-size: 14px; line-height: 1.6; margin: 0; font-style: italic;">
                P.S. Recruiters often spend a few seconds on a resume. Hunt matches you on actual fit so those seconds work in your favor.
              </p>
            </td>
          </tr>
          <tr>
            <td class="email-footer" style="padding: 24px 20%; border-top: 1px solid #e7e5e4;">
              <p style="color: #a8a29e; font-size: 12px; line-height: 1.5; margin: 0;">
                © 2026 Hunt. Apply where you’ll actually get hired.<br>
                <a href="https://hunt.careers" class="email-link" style="color: #78716c; text-decoration: none;">hunt.careers</a>
                ·
                <a href="mailto:support@hunt.careers" class="email-link" style="color: #78716c; text-decoration: none;">support@hunt.careers</a>
                ·
                <a href="https://x.com/talwinderbuilds" class="email-link" style="color: #78716c; text-decoration: none;">@talwinderbuilds</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
```

---

## 3. Magic Link

Not used in the app today. Paste it anyway so Supabase doesn’t send the default if you ever turn it on. The body shows the code, same as signup.

**Subject:** `Your Hunt sign-in code: {{ .Token }}`

```html
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="light dark">
  <meta name="supported-color-schemes" content="light dark">
  <style>
    :root { color-scheme: light dark; }
    @media (prefers-color-scheme: dark) {
      .email-body { background-color: #1c1917 !important; }
      .email-content { background-color: #1c1917 !important; }
      .email-text { color: #e7e5e4 !important; }
      .email-muted { color: #a8a29e !important; }
      .email-footer { color: #a8a29e !important; border-top-color: #44403c !important; }
      .email-link { color: #fdba74 !important; }
      .otp-code { background-color: #292524 !important; border-color: #44403c !important; }
      .otp-digit { color: #ffffff !important; }
      .wordmark { color: #ffffff !important; }
    }
    @media only screen and (max-width: 600px) {
      .email-body { background-color: #ffffff !important; }
      .email-wrapper { padding: 0 !important; }
      .email-content { border-radius: 0 !important; }
    }
    @media only screen and (max-width: 600px) and (prefers-color-scheme: dark) {
      .email-body { background-color: #1c1917 !important; }
    }
  </style>
</head>
<body class="email-body" style="margin: 0; padding: 0; background-color: #f6f6f4; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
    <tr>
      <td align="center" class="email-wrapper" style="padding: 40px 0;">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" class="email-content" style="background-color: #ffffff; border-radius: 14px; overflow: hidden;">
          <tr>
            <td style="padding: 28px 20% 0 20%;">
              <table role="presentation" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td style="vertical-align: middle; padding-right: 10px;">
                    <img src="https://hunt.careers/paper.png" alt="Hunt" width="26" height="26" style="display: block; border: 0;">
                  </td>
                  <td style="vertical-align: middle;">
                    <span class="wordmark" style="font-size: 20px; font-weight: 700; letter-spacing: -0.02em; color: #111111;">hunt<span style="color: #FF4500;">.</span></span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding: 32px 20% 40px 20%;">
              <p class="email-text" style="color: #111111; font-size: 16px; line-height: 1.6; margin: 0 0 16px 0;">
                Hi,
              </p>
              <p class="email-text" style="color: #111111; font-size: 16px; line-height: 1.6; margin: 0 0 24px 0;">
                Here’s your sign-in code. No password needed.
              </p>
              <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin: 0 auto 24px auto;">
                <tr>
                  <td class="otp-code" style="background-color: #f6f6f4; border: 1px solid #e7e5e4; border-radius: 10px; padding: 14px 24px;">
                    <span class="otp-digit" style="font-family: 'SF Mono', Monaco, 'Courier New', monospace; font-size: 22px; font-weight: 600; letter-spacing: 6px; color: #111111;">{{ .Token }}</span>
                  </td>
                </tr>
              </table>
              <p class="email-muted" style="color: #78716c; font-size: 14px; line-height: 1.6; margin: 0 0 24px 0; text-align: center;">
                This code expires in 1 hour.
              </p>
              <p class="email-muted" style="color: #78716c; font-size: 14px; line-height: 1.6; margin: 0;">
                If you didn’t request this, you can ignore it.
              </p>
              <p class="email-text" style="color: #111111; font-size: 16px; line-height: 1.6; margin: 24px 0 0 0;">
                Tal
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding: 0 20% 32px 20%;">
              <p class="email-muted" style="color: #a8a29e; font-size: 14px; line-height: 1.6; margin: 0; font-style: italic;">
                P.S. A short list of jobs you actually fit beats a hundred Easy Applies.
              </p>
            </td>
          </tr>
          <tr>
            <td class="email-footer" style="padding: 24px 20%; border-top: 1px solid #e7e5e4;">
              <p style="color: #a8a29e; font-size: 12px; line-height: 1.5; margin: 0;">
                © 2026 Hunt. Apply where you’ll actually get hired.<br>
                <a href="https://hunt.careers" class="email-link" style="color: #78716c; text-decoration: none;">hunt.careers</a>
                ·
                <a href="mailto:support@hunt.careers" class="email-link" style="color: #78716c; text-decoration: none;">support@hunt.careers</a>
                ·
                <a href="https://x.com/talwinderbuilds" class="email-link" style="color: #78716c; text-decoration: none;">@talwinderbuilds</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
```

---

## 4. Invite user

**Subject:** `You're invited to Hunt`

```html
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="light dark">
  <meta name="supported-color-schemes" content="light dark">
  <style>
    :root { color-scheme: light dark; }
    @media (prefers-color-scheme: dark) {
      .email-body { background-color: #1c1917 !important; }
      .email-content { background-color: #1c1917 !important; }
      .email-text { color: #e7e5e4 !important; }
      .email-muted { color: #a8a29e !important; }
      .email-footer { color: #a8a29e !important; border-top-color: #44403c !important; }
      .email-link { color: #fdba74 !important; }
      .otp-code { background-color: #292524 !important; border-color: #44403c !important; }
      .otp-digit { color: #ffffff !important; }
      .wordmark { color: #ffffff !important; }
    }
    @media only screen and (max-width: 600px) {
      .email-body { background-color: #ffffff !important; }
      .email-wrapper { padding: 0 !important; }
      .email-content { border-radius: 0 !important; }
    }
    @media only screen and (max-width: 600px) and (prefers-color-scheme: dark) {
      .email-body { background-color: #1c1917 !important; }
    }
  </style>
</head>
<body class="email-body" style="margin: 0; padding: 0; background-color: #f6f6f4; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
    <tr>
      <td align="center" class="email-wrapper" style="padding: 40px 0;">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" class="email-content" style="background-color: #ffffff; border-radius: 14px; overflow: hidden;">
          <tr>
            <td style="padding: 28px 20% 0 20%;">
              <table role="presentation" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td style="vertical-align: middle; padding-right: 10px;">
                    <img src="https://hunt.careers/paper.png" alt="Hunt" width="26" height="26" style="display: block; border: 0;">
                  </td>
                  <td style="vertical-align: middle;">
                    <span class="wordmark" style="font-size: 20px; font-weight: 700; letter-spacing: -0.02em; color: #111111;">hunt<span style="color: #FF4500;">.</span></span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding: 32px 20% 40px 20%;">
              <p class="email-text" style="color: #111111; font-size: 16px; line-height: 1.6; margin: 0 0 16px 0;">
                Hi,
              </p>
              <p class="email-text" style="color: #111111; font-size: 16px; line-height: 1.6; margin: 0 0 16px 0;">
                You’ve been invited to Hunt. Click below to create your account, then enter this code if you’re asked for one:
              </p>
              <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin: 0 auto 24px auto;">
                <tr>
                  <td class="otp-code" style="background-color: #f6f6f4; border: 1px solid #e7e5e4; border-radius: 10px; padding: 14px 24px;">
                    <span class="otp-digit" style="font-family: 'SF Mono', Monaco, 'Courier New', monospace; font-size: 22px; font-weight: 600; letter-spacing: 6px; color: #111111;">{{ .Token }}</span>
                  </td>
                </tr>
              </table>
              <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin: 0 0 24px 0;">
                <tr>
                  <td>
                    <a href="{{ .ConfirmationURL }}" style="display: inline-block; background-color: #FF4500; color: #ffffff; text-decoration: none; font-weight: 600; font-size: 14px; padding: 11px 18px; border-radius: 10px;">
                      Accept invitation
                    </a>
                  </td>
                </tr>
              </table>
              <p class="email-muted" style="color: #78716c; font-size: 14px; line-height: 1.6; margin: 0;">
                This invitation expires in 24 hours.
              </p>
              <p class="email-text" style="color: #111111; font-size: 16px; line-height: 1.6; margin: 24px 0 0 0;">
                See you inside,<br>Tal
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding: 0 20% 32px 20%;">
              <p class="email-muted" style="color: #a8a29e; font-size: 14px; line-height: 1.6; margin: 0; font-style: italic;">
                P.S. We pull roles from company career pages, not job boards, so you see them before they get buried.
              </p>
            </td>
          </tr>
          <tr>
            <td class="email-footer" style="padding: 24px 20%; border-top: 1px solid #e7e5e4;">
              <p style="color: #a8a29e; font-size: 12px; line-height: 1.5; margin: 0;">
                © 2026 Hunt. Apply where you’ll actually get hired.<br>
                <a href="https://hunt.careers" class="email-link" style="color: #78716c; text-decoration: none;">hunt.careers</a>
                ·
                <a href="mailto:support@hunt.careers" class="email-link" style="color: #78716c; text-decoration: none;">support@hunt.careers</a>
                ·
                <a href="https://x.com/talwinderbuilds" class="email-link" style="color: #78716c; text-decoration: none;">@talwinderbuilds</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
```

---

## 5. Change Email Address

**Subject:** `Confirm your new Hunt email: {{ .Token }}`

```html
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="light dark">
  <meta name="supported-color-schemes" content="light dark">
  <style>
    :root { color-scheme: light dark; }
    @media (prefers-color-scheme: dark) {
      .email-body { background-color: #1c1917 !important; }
      .email-content { background-color: #1c1917 !important; }
      .email-text { color: #e7e5e4 !important; }
      .email-muted { color: #a8a29e !important; }
      .email-footer { color: #a8a29e !important; border-top-color: #44403c !important; }
      .email-link { color: #fdba74 !important; }
      .otp-code { background-color: #292524 !important; border-color: #44403c !important; }
      .otp-digit { color: #ffffff !important; }
      .wordmark { color: #ffffff !important; }
    }
    @media only screen and (max-width: 600px) {
      .email-body { background-color: #ffffff !important; }
      .email-wrapper { padding: 0 !important; }
      .email-content { border-radius: 0 !important; }
    }
    @media only screen and (max-width: 600px) and (prefers-color-scheme: dark) {
      .email-body { background-color: #1c1917 !important; }
    }
  </style>
</head>
<body class="email-body" style="margin: 0; padding: 0; background-color: #f6f6f4; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
    <tr>
      <td align="center" class="email-wrapper" style="padding: 40px 0;">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" class="email-content" style="background-color: #ffffff; border-radius: 14px; overflow: hidden;">
          <tr>
            <td style="padding: 28px 20% 0 20%;">
              <table role="presentation" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td style="vertical-align: middle; padding-right: 10px;">
                    <img src="https://hunt.careers/paper.png" alt="Hunt" width="26" height="26" style="display: block; border: 0;">
                  </td>
                  <td style="vertical-align: middle;">
                    <span class="wordmark" style="font-size: 20px; font-weight: 700; letter-spacing: -0.02em; color: #111111;">hunt<span style="color: #FF4500;">.</span></span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding: 32px 20% 40px 20%;">
              <p class="email-text" style="color: #111111; font-size: 16px; line-height: 1.6; margin: 0 0 16px 0;">
                Hi,
              </p>
              <p class="email-text" style="color: #111111; font-size: 16px; line-height: 1.6; margin: 0 0 24px 0;">
                Enter this code to confirm this as your new Hunt email:
              </p>
              <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin: 0 auto 24px auto;">
                <tr>
                  <td class="otp-code" style="background-color: #f6f6f4; border: 1px solid #e7e5e4; border-radius: 10px; padding: 14px 24px;">
                    <span class="otp-digit" style="font-family: 'SF Mono', Monaco, 'Courier New', monospace; font-size: 22px; font-weight: 600; letter-spacing: 6px; color: #111111;">{{ .Token }}</span>
                  </td>
                </tr>
              </table>
              <p class="email-muted" style="color: #78716c; font-size: 14px; line-height: 1.6; margin: 0 0 24px 0; text-align: center;">
                This code expires in 1 hour.
              </p>
              <p class="email-muted" style="color: #78716c; font-size: 14px; line-height: 1.6; margin: 0;">
                Didn’t request this? Email <a href="mailto:support@hunt.careers" class="email-link" style="color: #78716c;">support@hunt.careers</a> right away.
              </p>
              <p class="email-text" style="color: #111111; font-size: 16px; line-height: 1.6; margin: 24px 0 0 0;">
                Tal
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding: 0 20% 32px 20%;">
              <p class="email-muted" style="color: #a8a29e; font-size: 14px; line-height: 1.6; margin: 0; font-style: italic;">
                P.S. The average job search drags on because people apply to 200 roles they don’t fit. Hunt is for the 12 you do.
              </p>
            </td>
          </tr>
          <tr>
            <td class="email-footer" style="padding: 24px 20%; border-top: 1px solid #e7e5e4;">
              <p style="color: #a8a29e; font-size: 12px; line-height: 1.5; margin: 0;">
                © 2026 Hunt. Apply where you’ll actually get hired.<br>
                <a href="https://hunt.careers" class="email-link" style="color: #78716c; text-decoration: none;">hunt.careers</a>
                ·
                <a href="mailto:support@hunt.careers" class="email-link" style="color: #78716c; text-decoration: none;">support@hunt.careers</a>
                ·
                <a href="https://x.com/talwinderbuilds" class="email-link" style="color: #78716c; text-decoration: none;">@talwinderbuilds</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
```

---

## How to apply

1. Open **Authentication → Email Templates** in the Hunt Supabase project.
2. For each template, paste the subject, then copy everything inside the `html` block into the body.
3. Save.

**Confirm signup** and **Reset Password** are the two the app actually sends today. Do those first, then paste the others so the default Supabase templates never go out.

To test: sign up with a real inbox, or use **Authentication → Users → Invite**.
