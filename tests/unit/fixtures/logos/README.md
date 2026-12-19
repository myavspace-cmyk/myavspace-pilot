Logo test fixtures for tests/unit/company-branding.media.test.mjs: small images written by a real encoder
(Pillow 13), so the validator is checked against what design tools actually produce. `ok-*` must be accepted,
`bad-*` refused: text chunk, EXIF, ICC profile, comment, animation, and bytes after the end marker. Other damaged
and edge-case files are built inside the test.
