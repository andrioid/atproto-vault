/**
 * The vault UI: sign-in, account creation and unlock (RFC 008). Used by the
 * extension popup and by the site's interactive demo.
 */
import { element, nextFrame } from "./dom.ts";
import { LoginsView } from "./logins-view.ts";
import { syncText } from "./sync-text.ts";
import type { VaultClient, VaultStatus } from "./vault-client.ts";

export type { SyncStatus, VaultClient, VaultStatus } from "./vault-client.ts";
export { integrityWarning, syncWarning } from "./sync-text.ts";

interface Field {
  readonly name: string;
  readonly label: string;
  readonly type: string;
}

type Values = ReadonlyMap<string, string>;

const value = (values: Values, name: string): string => values.get(name) ?? "";

const readValues = (form: HTMLFormElement, fields: readonly Field[]): Values => {
  const data = new FormData(form);
  return new Map(
    fields.map((field) => {
      const entry = data.get(field.name);
      return [field.name, typeof entry === "string" ? entry : ""];
    }),
  );
};

class VaultUi {
  readonly #root: HTMLElement;
  readonly #errorLine: HTMLElement;
  readonly #client: VaultClient;

  public constructor(root: HTMLElement, errorLine: HTMLElement, client: VaultClient) {
    this.#root = root;
    this.#errorLine = errorLine;
    this.#client = client;
  }

  public readonly refresh = async (): Promise<void> => {
    this.#render(await this.#client.status());
  };

  public readonly showError = (error: unknown): void => {
    this.#errorLine.textContent = error instanceof Error ? error.message : String(error);
  };

  /** A form whose button shows progress while `onSubmit` runs. */
  readonly #form = (
    fields: readonly Field[],
    submitLabel: string,
    onSubmit: (values: Values) => Promise<void>,
  ): HTMLFormElement => {
    const form = element("form");
    for (const field of fields) {
      const input = element("input", { name: field.name, type: field.type, required: true });
      input.setAttribute("aria-label", field.label);
      input.placeholder = field.label;
      form.append(input);
    }
    const button = element("button", { type: "submit", textContent: submitLabel });
    form.append(button);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      this.showError("");
      const values = readValues(form, fields);
      button.disabled = true;
      button.textContent = "Working…";
      nextFrame()
        .then(() => onSubmit(values))
        .catch(this.showError)
        .finally(() => {
          button.disabled = false;
          button.textContent = submitLabel;
        });
    });
    return form;
  };

  readonly #signInView = (): Node =>
    this.#form(
      [{ name: "handle", label: "Your handle, e.g. alice.example.com", type: "text" }],
      "Sign in",
      async (values) => {
        this.#render(await this.#client.signIn(value(values, "handle").trim()));
      },
    );

  readonly #showSecretKey = (secretKey: string): void => {
    const done = element("button", { textContent: "I've saved it" });
    done.addEventListener("click", () => {
      this.refresh().catch(this.showError);
    });
    this.#root.replaceChildren(
      element("p", {
        textContent:
          "Your secret key. Save it somewhere safe: you need it, with your password, on every new device.",
      }),
      element("code", { textContent: secretKey }),
      done,
    );
  };

  readonly #createView = (): Node =>
    this.#form(
      [
        { name: "password", label: "Choose a master password", type: "password" },
        { name: "confirm", label: "Repeat the master password", type: "password" },
      ],
      "Create vault",
      async (values) => {
        if (value(values, "password") !== value(values, "confirm")) {
          throw new Error("The passwords don't match");
        }
        this.#showSecretKey(await this.#client.createAccount(value(values, "password")));
      },
    );

  readonly #unlockView = (status: VaultStatus): Node => {
    const fields: Field[] = [{ name: "password", label: "Master password", type: "password" }];
    if (!status.hasSecretKey) {
      fields.push({ name: "secretKey", label: "Secret key", type: "text" });
    }
    return this.#form(fields, "Unlock", async (values) => {
      const secretKey = status.hasSecretKey ? undefined : value(values, "secretKey");
      this.#render(await this.#client.unlock(value(values, "password"), secretKey));
    });
  };

  readonly #unlockedView = (status: VaultStatus): Node => {
    const lockButton = element("button", { type: "button", textContent: "Lock" });
    lockButton.addEventListener("click", () => {
      this.#client.lock().then(this.refresh).catch(this.showError);
    });
    const line = element("p", { className: "status" });
    const warning = element("p", { className: "warning sync-warning" });
    const showSync = (current: VaultStatus): void => {
      line.textContent = `Unlocked: ${current.did ?? ""}. ${syncText(current)}`;
      warning.textContent = current.sync?.warning ?? "";
    };
    showSync(status);
    const slot = element("div");
    // Listing syncs first, so show the sync state again afterwards.
    const afterList = (): void => {
      this.#client.status().then(showSync).catch(this.showError);
    };
    new LoginsView(slot, this.#client, this.showError, afterList).showList().catch(this.showError);
    const container = element("div");
    container.append(line, warning, slot, lockButton);
    return container;
  };

  readonly #render = (status: VaultStatus): void => {
    let view: Node;
    if (status.unlocked) {
      view = this.#unlockedView(status);
    } else if (status.hasAccount) {
      view = this.#unlockView(status);
    } else if (status.signedIn) {
      view = this.#createView();
    } else {
      view = this.#signInView();
    }
    this.#root.replaceChildren(view);
  };
}

/**
 * Mounts the UI into `root`, showing errors in `errorLine`. Returns a
 * function that re-reads the status and re-renders.
 */
export const mountVaultUi = async (
  root: HTMLElement,
  errorLine: HTMLElement,
  client: VaultClient,
): Promise<() => Promise<void>> => {
  const ui = new VaultUi(root, errorLine, client);
  try {
    await ui.refresh();
  } catch (error) {
    ui.showError(error);
  }
  return ui.refresh;
};
