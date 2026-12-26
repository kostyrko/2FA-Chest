import { runVaultPage, show } from "../ui/vault-page";
import { accountList } from "./account-list";
import { addAccount } from "./add-account";

const openList = async () =>
  show(await accountList((spaces, spaceId) => show(addAccount(spaces, spaceId, openList))));

runVaultPage({
  onOpen: openList,
  onNoVault: async () => {
    await chrome.tabs.create({ url: chrome.runtime.getURL("setup/setup.html") });
    window.close();
  },
});
