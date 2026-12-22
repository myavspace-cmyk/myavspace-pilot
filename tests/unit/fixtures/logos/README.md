Logo test fixtures for tests/unit/company-branding.media.test.mjs (D4 revision 3: PNG-only uploads, decoded to RGBA).

- `ok-*.png`: written by a real encoder (Pillow 13); must decode. `ok-text.png` carries a tEXt chunk with markup,
  which is skipped (never stored or served).
- `bad-jpeg.jpg`, `bad-webp.webp`: valid images in formats V1 refuses ("upload the logo as a PNG").
- `truth/`: Pillow-written PNGs of every colour type the decoder converts (RGBA, RGB, grey, grey + alpha, 1-bit,
  1/2/4/8-bit palette, palette with transparency) at 13 x 7, so bit packing and row filters are exercised.
  `truth/expected.json` holds Pillow's own RGBA decoding of each file (SHA-256 of the bytes): the decoder must match
  exactly. 16-bit, interlaced and colour-key transparency cases are built inside the test with exact expected pixels.
