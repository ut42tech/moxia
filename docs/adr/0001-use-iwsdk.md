# 0001: Build the client on Immersive Web SDK

- Status: Accepted
- Date: 2026-11-26

## Context

The app targets co-located multi-user mixed reality on Meta Quest, with AI agents placed in
the shared physical space. The previous system (a desktop-VR metaverse) is not being extended;
the client is rebuilt from scratch.

## Decision

Use Meta's Immersive Web SDK (IWSDK) on WebXR for the client.

## Consequences

- Runs in Quest Browser; no app-store build. Iteration is a page reload.
- Three.js + ECS; the client and server share one TypeScript toolchain and protocol package.
- Tied to WebXR feature support in Quest Browser (e.g. anchors, scene understanding).
