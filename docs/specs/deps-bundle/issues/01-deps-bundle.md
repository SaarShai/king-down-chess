# Reduce dependencies and the offline install

Status: built

Workstream C1 removes five direct dependencies and moves the iOS platform
adapter to development dependencies. The plugin and Muse use one MCP SDK.
The empty-capture change waits for a rebuild of the rules evidence tied to
the engine source digest.

The launch worker requires 154 URLs and about 4.94 MB. The base build
required 365 URLs and 21,148,743 bytes. The worker caches secondary files
on first use. A wide screen can show the square Home still before the wide
still has entered the cache.

The static Papercraft graph saves about 254 KB, or 94 KB with gzip.
The board API loads the painted renderer only when Classic or fallback
needs it. The generated Home page has zero duplicate preloads.

Older custom-piece saves still load the 68 figures from `public/ui/workshop/`.
The worker keeps these figures outside the install. The eleven Workshop UI
files total 309,315 bytes at the base commit. Workshop, tablet, design and
legend checks still use those files. The BoardFit and Sharpness switches
stay because each has explicit test coverage.

The first visit still needs the network for secondary art and sounds. Local
play, bot replies and save restore passed on both renderers with the network
off. The legacy page restored the same save offline.
