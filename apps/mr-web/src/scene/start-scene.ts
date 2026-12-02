/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { RoomSummary } from '@moxia/protocol';
import { World } from '@iwsdk/core';
import projectOptions from 'virtual:iwsdk-project';
import { PanelSystem } from './panel.js';
import { RobotSystem } from './robot.js';
import { showWiring } from './wiring-view.js';

/**
 * Creates the IWSDK World in the container and registers the systems. Call once.
 * `token` returns the session's bearer token, for joining `room`.
 */
export async function startScene(
  container: HTMLDivElement,
  token: () => string | null,
  room: RoomSummary,
): Promise<void> {
  showWiring(token(), room);
  const world = await World.create(container, projectOptions);
  world.registerSystem(RobotSystem);
  world.registerSystem(PanelSystem);
}
