import { inOrder, type Space, type VaultData } from "./account";
import { InvalidInputError } from "./invalid-input";

/** One change to the spaces, or to which space accounts are in. */
export type SpaceChange =
  | { kind: "add"; name: string; color: string }
  | { kind: "edit"; id: string; name: string; color: string }
  /** `to` is the new position, counted from 0. */
  | { kind: "order"; id: string; to: number }
  /** `moveTo` is the space that takes over the accounts. With `null`, they are deleted too. */
  | { kind: "delete"; id: string; moveTo: string | null }
  | { kind: "move-accounts"; accounts: string[]; to: string }
  /** `accounts` are all accounts of the space, from the top of the list to the bottom. */
  | { kind: "order-accounts"; id: string; accounts: string[] };

/** Chosen so that a dot stands out on the lid and on light and dark pages. */
export const SPACE_COLORS = [
  "#2E8B62",
  "#3B82D6",
  "#8B6BE0",
  "#D6559A",
  "#D9534A",
  "#C97A1E",
  "#8A8F2B",
  "#7A8791",
];

export const LONGEST_SPACE_NAME = 40;
export const MOST_SPACES = 50;

export const comparableName = (name: string) => name.trim().toLocaleLowerCase();

/** Two spaces with one name could not be told apart, because colour alone is not enough. */
export const isNameTaken = (spaces: Space[], name: string, exceptId?: string) =>
  spaces.some(
    (space) => space.id !== exceptId && comparableName(space.name) === comparableName(name),
  );

/** Works out a change. `subject` names it in the list of changes that can be undone. */
export function changeSpaces(
  { spaces, accounts }: VaultData,
  change: SpaceChange,
  newId: () => string,
): { data: VaultData; subject: string } {
  const at = (id: string) => {
    const index = spaces.findIndex((space) => space.id === id);
    const space = spaces[index];
    if (!space) throw new InvalidInputError("Unknown space");
    return { index, space };
  };
  const checked = (value: { name: string; color: string }, id?: string) => {
    const name = typeof value.name === "string" ? value.name.trim() : "";
    if (name === "" || name.length > LONGEST_SPACE_NAME) throw new InvalidInputError("Bad name");
    if (isNameTaken(spaces, name, id)) throw new InvalidInputError("The name is taken");
    if (!SPACE_COLORS.includes(value.color)) throw new InvalidInputError("Unknown colour");
    return { name, color: value.color };
  };

  switch (change.kind) {
    case "add": {
      if (spaces.length >= MOST_SPACES) throw new InvalidInputError("Too many spaces");
      const space = { id: newId(), ...checked(change) };
      return { data: { spaces: [...spaces, space], accounts }, subject: space.name };
    }
    case "edit": {
      const { space } = at(change.id);
      const after = { ...space, ...checked(change, space.id) };
      const all = spaces.map((each) => (each === space ? after : each));
      return { data: { spaces: all, accounts }, subject: after.name };
    }
    case "order": {
      const { index, space } = at(change.id);
      if (!Number.isInteger(change.to) || change.to < 0 || change.to >= spaces.length) {
        throw new InvalidInputError("Bad position");
      }
      const all = spaces.toSpliced(index, 1).toSpliced(change.to, 0, space);
      return { data: { spaces: all, accounts }, subject: space.name };
    }
    case "delete": {
      const { space } = at(change.id);
      if (spaces.length === 1) throw new InvalidInputError("The last space stays");
      const { moveTo } = change;
      if (moveTo === space.id) throw new InvalidInputError("Accounts can't stay");
      const target = moveTo === null ? null : at(moveTo).space.id;
      return {
        data: {
          spaces: spaces.filter((each) => each !== space),
          accounts: accounts.flatMap((account) => {
            if (account.spaceId !== space.id) return [account];
            return target === null ? [] : [{ ...account, spaceId: target }];
          }),
        },
        subject: space.name,
      };
    }
    case "move-accounts": {
      const { space } = at(change.to);
      const moving = new Set(change.accounts);
      const moved = accounts.map((account) =>
        moving.has(account.id) ? { ...account, spaceId: space.id } : account,
      );
      return { data: { spaces, accounts: moved }, subject: space.name };
    }
    case "order-accounts": {
      const { space } = at(change.id);
      const listed = inOrder(accounts);
      const here = new Map(
        listed.filter(({ spaceId }) => spaceId === space.id).map((each) => [each.id, each]),
      );
      const wanted = change.accounts.flatMap((id) => here.get(id) ?? []);
      // One was added, moved or deleted in another tab, so the user has not seen this list.
      const isWhole = wanted.length === change.accounts.length && wanted.length === here.size;
      if (!isWhole || new Set(wanted).size !== here.size) {
        throw new InvalidInputError("Not all accounts of the space");
      }
      const now = [...here.values()];
      // Numbering them again would take an undo copy for nothing.
      if (wanted.every((account, index) => account === now[index])) {
        return { data: { spaces, accounts }, subject: space.name };
      }
      // The list of all spaces changes only in the places that these accounts have.
      const next = inOrder(
        wanted.map((account, index) => ({ ...account, order: -index })),
      ).values();
      const places = listed.map((each) =>
        each.spaceId === space.id ? (next.next().value ?? each) : each,
      );
      const order = new Map(places.map(({ id }, index) => [id, places.length - index]));
      const moved = accounts.map((each) => ({ ...each, order: order.get(each.id) ?? each.order }));
      return { data: { spaces, accounts: moved }, subject: space.name };
    }
    default:
      throw new InvalidInputError("Unknown change");
  }
}
