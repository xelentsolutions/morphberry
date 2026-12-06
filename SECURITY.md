# Security

## Reporting a problem

If you find a security problem in Morphberry, please report it privately to [info@xelent.pk](mailto:info@xelent.pk) instead of opening a public issue. Tell us what you found and how to reproduce it.

Morphberry is an internal tool offered to the public without support. We will look at reports, but we do not promise a response time or a fix.

## How Morphberry is designed

- **Files stay on the device.** Images, PDFs and fonts are processed in the browser or the desktop app and are not uploaded.
- **Strict content security policy.** The app only loads its own code. The only other hosts it may contact are the configured AI model host and, if the user turns it on, Google Fonts.
- **Model files are checked.** Every AI model download is compared with a pinned SHA-256 checksum before it is stored or run.
- **Files are treated as untrusted.** There are limits on file size, pixel count and page count, and damaged or unsupported files are rejected with a message.
- **The desktop app has narrow file access.** It can read and write only what the user picks in a native open or save dialog.

## What is out of scope

- Problems that require an already-compromised device or browser.
- The behaviour or accuracy of the third-party AI models.
- Third-party services a user chooses to enable.
