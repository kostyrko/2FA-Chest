import { DeviceSettings } from "../../src/background/device-settings";
import { type AskKeeper, VaultService } from "../../src/background/vault-service";
import { VaultKeeper } from "../../src/keeper/vault-keeper";
import { CommandError, errorCode } from "../../src/shared/errors";
import { SafeStorage } from "../../src/vault/safe-storage";
import { argon2id, newAccount, QUICK_COST, TestArea } from "./vault";

/** The service worker and the keeper page, joined without a browser. */
export class TestExtension {
  area = new TestArea();
  clock = 59_000;
  elapsed = 0;
  notices = 0;
  /** Every answer that left the keeper. */
  answers: unknown[] = [];
  beforeAnswer: (command: string) => Promise<void> = async () => {};
  device = new DeviceSettings(new TestArea());
  keeper = this.newKeeper();
  service = this.newService();

  newKeeper() {
    return new VaultKeeper({
      argon2id,
      cost: QUICK_COST,
      clock: () => this.clock,
      elapsed: () => this.elapsed,
      onLock: () => this.notices++,
    });
  }

  newService() {
    const askKeeper: AskKeeper = async (command, request) => {
      await this.beforeAnswer(command);
      const handle = this.keeper[command] as (value: unknown) => Promise<unknown>;
      try {
        const reply = JSON.parse(JSON.stringify(await handle(structuredClone(request))));
        this.answers.push(reply);
        return reply;
      } catch (error) {
        throw new CommandError(errorCode(error));
      }
    };
    return new VaultService({
      storage: new SafeStorage(this.area),
      askKeeper,
      device: this.device,
    });
  }

  wait(milliseconds: number) {
    this.clock += milliseconds;
    this.elapsed += milliseconds;
  }

  async add() {
    const { spaces } = await this.service.view({});
    const account = newAccount(spaces[0]?.id ?? "");
    const reply = await this.service.addAccount({ account, evenIfDuplicate: true });
    return "added" in reply ? reply.added : "";
  }
}
