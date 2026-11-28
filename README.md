# World Space Studio

Earth-scale simulation project. Independent-hosting migration in progress.

This public repository currently contains a standalone preview gateway and its tests, not the complete simulation engine. Historical project source and research data remain in a separate backup pending redistribution and privacy review. No live deployment is configured.

## Local verification

Use Node.js 22 or later:

```sh
node --test standalone/worker.test.mjs
```

The preview gateway disables the previous account API and passes read-only requests to a separately reviewed static asset binding. It must not be deployed with the original project directory or unreviewed assets. Configure independent authentication and storage before enabling account features.
