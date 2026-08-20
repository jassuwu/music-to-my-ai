/**
 * Note: When using the Node.JS APIs, the config file
 * doesn't apply. Instead, pass options directly to the APIs.
 *
 * All configuration options: https://remotion.dev/docs/config
 */

import { Config } from "@remotion/cli/config";

Config.setRspack(true);
/* The frame is near-black with a lime accent and a grain plate over it; JPEG
   banding shows in both. PNG frames cost render time and nothing else. */
Config.setVideoImageFormat("png");
Config.setCodec("h264");
Config.setCrf(16);
Config.setOverwriteOutput(true);
