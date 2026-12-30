# RJQ rehearsal audio package

The public rehearsal website contains **no recordings**. Audio is downloaded from Google Drive and imported into the actor's browser. Drive access is managed separately by production.

## Official package format

- A standard ZIP archive, using stored (uncompressed) entries: MP3 is already compressed.
- `rjq-manifest.json` describes the package and each track: schema `rjq-rehearsal-audio`, schema version 1, package version, script version, song ID and number, mode (`original` or `karaoke`), relative path, filename, bytes and SHA-256 checksum.
- One MP3 per song and mode; filenames begin with the libretto number.
- The first release, v1.0, contains 20 original and 21 karaoke tracks. Compact rehearsal encoding is MP3 at 112 kbps. Higher-quality individual recordings remain separate.
- Obertura (1), Entr’acte (12) and Música de salida (24) have no identified main package files. Spoken recordings and alternate takes are not part of this package.
- The browser checks every entry and checksum before importing. New/changed tracks are stored atomically in IndexedDB; identical hashes are skipped. Differing manually imported tracks require confirmation to replace.

## Publication workflow

1. Build the ZIP from production's authorized recordings, preserving song IDs and modes from the current libretto.
2. Update the manifest version, file lengths and checksums. Verify all tracks and package integrity.
3. Upload the ZIP to the restricted production Drive folder. To preserve download access, replace the existing Drive file version when practical rather than creating a new public link.
4. Update the website's package information if counts, size or the verified download link change.
5. Test import, re-import, replacement protection and local playback. Keep the individual-track import as a fallback.

This is a browser-local importer, not a Google Drive OAuth integration or a service worker/PWA. Browser storage may be cleared by the operating system.
