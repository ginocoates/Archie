import { DesktopSession } from "../../apps/desktop/src/session";
import { desktopCommands } from "../../apps/desktop/src/commands";
import { createLibraryStore } from "../../apps/desktop/src/library";
import { join } from "node:path";
const dir = process.argv[2];
const session = new DesktopSession({
  locks: join(dir, "locks"),
  chooseSave: async () => join(dir, "Authored Ω.archie.yaml"),
  chooseOpen: async () => join(dir, "Fixture.yaml"),
  decision: async () => "discard",
  updated: (view) => process.send!({ view }),
});
const commands = desktopCommands(session, createLibraryStore(join(dir, "library.json")));
process.on(
  "message",
  async (message: { id: number; name: keyof typeof commands; args: unknown[] }) => {
    try {
      const op = commands[message.name] as (...args: unknown[]) => unknown;
      const value = await op(...message.args);
      process.send!({ id: message.id, value });
    } catch (e) {
      process.send!({ id: message.id, error: String(e) });
    }
  },
);
