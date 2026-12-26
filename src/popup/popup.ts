import { askBackground } from "../shared/messaging";
import { runVaultPage, show } from "../ui/vault-page";
import { accountList } from "./account-list";
import { addAccount } from "./add-account";
import { allowSite } from "./allow-site";
import { lookAlikeFor, openPage } from "./open-page";
import { lookAlikeWarning } from "./warning";

let isWarned = false;

const openList = async (): Promise<void> => {
  const page = await openPage();
  const view = await askBackground("view", {});
  const lookAlike = page && lookAlikeFor(page.origin, view.accounts);
  if (page && lookAlike?.kind === "imitates" && !isWarned) {
    const onList = () => {
      isWarned = true;
      void openList();
    };
    return show(lookAlikeWarning(page, lookAlike.saved, onList));
  }
  const list = await accountList(view, {
    site: page && { origin: page.origin, lookAlike },
    onAdd: (spaceId) => show(addAccount(view, { spaceId, page, onDone: openList })),
    onAllow: () => page && show(allowSite(view, page, openList)),
  });
  show(list);
};

runVaultPage({
  onOpen: openList,
  onNoVault: async () => {
    await chrome.tabs.create({ url: chrome.runtime.getURL("setup/setup.html") });
    window.close();
  },
});
