/**
 * The unlocked vault: a searchable list of logins and an editor (ITM-01,
 * ITM-04; RFC 008: logins are managed in the popup in milestone 1).
 */
import { element } from "./dom.ts";
import type { Login, LoginEntry, Suggestion, VaultClient } from "./vault-client.ts";

const emptyLogin: Login = { title: "", username: "", password: "", urls: [], notes: "" };

const matches = (entry: LoginEntry, query: string): boolean => {
  const needle = query.trim().toLowerCase();
  return [entry.login.title, entry.login.username, ...entry.login.urls].some((text) =>
    text.toLowerCase().includes(needle),
  );
};

const labelled = (label: string, control: HTMLInputElement | HTMLTextAreaElement): Node => {
  control.setAttribute("aria-label", label);
  control.placeholder = label;
  return control;
};

/** Reads the editor's fields back into a login. */
const readLogin = (form: HTMLFormElement): Login => {
  const data = new FormData(form);
  const text = (name: string): string => {
    const entry = data.get(name);
    return typeof entry === "string" ? entry : "";
  };
  return {
    title: text("title").trim(),
    username: text("username"),
    password: text("password"),
    urls: text("urls")
      .split("\n")
      .map((url) => url.trim())
      .filter((url) => url.length > 0),
    notes: text("notes"),
  };
};

const editorFields = (login: Login): Node[] => {
  const password = element("input", { name: "password", type: "password", value: login.password });
  const show = element("input", { type: "checkbox" });
  show.addEventListener("change", () => {
    password.type = show.checked ? "text" : "password";
  });
  const showLabel = element("label", { className: "show-password" });
  showLabel.append(show, " Show password");
  return [
    labelled("Title", element("input", { name: "title", required: true, value: login.title })),
    labelled("Username", element("input", { name: "username", value: login.username })),
    labelled("Password", password),
    showLabel,
    labelled(
      "Website addresses, one per line",
      element("textarea", { name: "urls", rows: 2, value: login.urls.join("\n") }),
    ),
    labelled("Notes", element("textarea", { name: "notes", rows: 3, value: login.notes })),
  ];
};

export class LoginsView {
  readonly #slot: HTMLElement;
  readonly #client: VaultClient;
  readonly #showError: (error: unknown) => void;
  /** Called after each listing, which syncs first. */
  readonly #afterList: () => void;

  public constructor(
    slot: HTMLElement,
    client: VaultClient,
    showError: (error: unknown) => void,
    afterList: () => void,
  ) {
    this.#slot = slot;
    this.#client = client;
    this.#showError = showError;
    this.#afterList = afterList;
  }

  /** Loads the logins and shows the list. */
  public readonly showList = async (): Promise<void> => {
    this.#slot.replaceChildren(element("p", { textContent: "Loading logins…" }));
    const entries = await this.#client.listLogins().catch((error: unknown) => {
      this.#slot.replaceChildren(element("p", { textContent: "Couldn't load your logins." }));
      throw error;
    });
    const list = element("ul", { className: "logins" });
    const search = element("input", { type: "search", name: "search" });
    search.addEventListener("input", () => {
      this.#fillList(list, entries, search.value);
    });
    const add = element("button", { type: "button", textContent: "Add login" });
    add.addEventListener("click", () => {
      this.#showEditor();
    });
    this.#fillList(list, entries, "");
    const forPage = await this.#suggestionsView();
    this.#slot.replaceChildren(...forPage, labelled("Search logins", search), list, add);
    this.#afterList();
  };

  /** "For this site": the matching logins, each with a Fill button (BEX-01). */
  readonly #suggestionsView = async (): Promise<Node[]> => {
    const { suggestions, fill } = this.#client;
    if (suggestions === undefined || fill === undefined) {
      return [];
    }
    const found = await suggestions().catch((error: unknown) => {
      this.#showError(error);
      return [];
    });
    if (found.length === 0) {
      return [];
    }
    const list = element("ul", { className: "logins suggestions" });
    list.append(...found.map((suggestion) => this.#suggestionItem(suggestion, fill)));
    return [element("h2", { textContent: "For this site" }), list];
  };

  readonly #suggestionItem = (
    suggestion: Suggestion,
    fill: (secret: string) => Promise<void>,
  ): Node => {
    const button = element("button", { type: "button", className: "login fill" });
    button.append(
      element("strong", { textContent: `Fill ${suggestion.title}` }),
      element("span", {
        textContent:
          suggestion.match === "exact"
            ? suggestion.username
            : `${suggestion.username} (saved for a related site)`,
      }),
    );
    button.addEventListener("click", (event) => {
      // Only a real user action fills; synthetic clicks never do (RFC 008).
      if (!event.isTrusted) {
        return;
      }
      this.#showError("");
      fill(suggestion.secret).catch(this.#showError);
    });
    const item = element("li");
    item.append(button);
    return item;
  };

  readonly #fillList = (list: HTMLElement, entries: readonly LoginEntry[], query: string): void => {
    const shown = entries.filter((entry) => matches(entry, query));
    list.replaceChildren(
      ...shown.map((entry) => {
        const open = element("button", { type: "button", className: "login" });
        open.append(
          element("strong", { textContent: entry.login.title }),
          element("span", { textContent: entry.login.username }),
        );
        open.addEventListener("click", () => {
          this.#showEditor(entry);
        });
        const item = element("li");
        item.append(open);
        return item;
      }),
    );
    if (shown.length === 0) {
      list.replaceChildren(
        element("li", { textContent: entries.length === 0 ? "No logins yet." : "No matches." }),
      );
    }
  };

  /** Shows the editor for `entry`, or for a new login. */
  readonly #showEditor = (entry?: LoginEntry): void => {
    const form = element("form", { className: "editor" });
    const save = element("button", { type: "submit", textContent: "Save" });
    const cancel = element("button", { type: "button", textContent: "Cancel" });
    cancel.addEventListener("click", () => {
      this.showList().catch(this.#showError);
    });
    form.append(...editorFields(entry?.login ?? emptyLogin), save, cancel);
    if (entry !== undefined) {
      form.append(this.#deleteControl(entry));
    }
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      this.#showError("");
      save.disabled = true;
      save.textContent = "Saving…";
      this.#client
        .saveLogin(
          readLogin(form),
          entry === undefined ? undefined : { secret: entry.secret, revision: entry.revision },
        )
        .then(this.showList)
        .catch((error: unknown) => {
          this.#showError(error);
          save.disabled = false;
          save.textContent = "Save";
        });
    });
    this.#slot.replaceChildren(form);
  };

  /** Delete, then a confirmation, since a deletion removes all history. */
  readonly #deleteControl = (entry: LoginEntry): Node => {
    const slot = element("div", { className: "delete" });
    const start = element("button", { type: "button", textContent: "Delete" });
    start.addEventListener("click", () => {
      const confirm = element("button", { type: "button", textContent: "Delete login" });
      const keep = element("button", { type: "button", textContent: "Keep" });
      keep.addEventListener("click", () => {
        slot.replaceChildren(start);
      });
      confirm.addEventListener("click", () => {
        this.#showError("");
        confirm.disabled = true;
        confirm.textContent = "Deleting…";
        this.#client
          .deleteLogin({ secret: entry.secret, revision: entry.revision })
          .then(this.showList)
          .catch((error: unknown) => {
            this.#showError(error);
            slot.replaceChildren(start);
          });
      });
      slot.replaceChildren(
        element("p", { textContent: `Delete ${entry.login.title} and its history?` }),
        confirm,
        keep,
      );
    });
    slot.append(start);
    return slot;
  };
}
