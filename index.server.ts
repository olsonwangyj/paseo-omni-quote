import type { PluginServerContext } from "@getpaseo/plugin/server";
import { annotationsSearchRpc } from "./shared/annotation";
import { omniQuoteSettings } from "./shared/settings";

export default function contribute(server: PluginServerContext) {
  server.registerSettings(omniQuoteSettings);
  server.handle(annotationsSearchRpc, async () => ({ items: [] }));
  return () => {};
}
