import { isAllowedFor } from "../core/sites";
import type { AccountView } from "../shared/messages";
import { askBackground } from "../shared/messaging";
import { runVaultPage, show } from "../ui/vault-page";
import { accountList } from "./account-list";
import { addAccount } from "./add-account";
import { allowSite } from "./allow-site";
import { codeTests } from "./code-tests";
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
  const testing = view.accounts.find(({ id }) => id === view.testing);
  const test = async (account: AccountView) => {
    const isAllowed = page !== null && isAllowedFor(account.sites, page.origin);
    show(await codeTests(account, isAllowed ? page : null, page?.origin ?? null, openList));
  };
  // The popup closed when the tester went to the page, and comes back to the same test.
  if (testing && (await askBackground("state", {})).workbench) return test(testing);
  const list = await accountList(view, {
    site: page && { ...page, lookAlike },
    onAdd: async (spaceId) => {
      const { workbench } = await askBackground("state", {});
      show(addAccount(view, { spaceId, page, workbench, onDone: openList }));
    },
    onTest: (account) => void test(account),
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
