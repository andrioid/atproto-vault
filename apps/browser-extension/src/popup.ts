/**
 * Toolbar popup: sign-in, account creation and unlock (RFC 008). The master
 * password goes straight to the key holder, never through the service worker.
 */
import {
  type BackgroundRequest,
  type KeyHolderRequest,
  type VaultStatus,
  isReply,
  isString,
  isUndefined,
  isVaultStatus,
  replyValue,
} from "./messages.ts";

const app = document.querySelector("#app");
const errorLine = document.querySelector("#error");

const send = async <T>(
  request: BackgroundRequest | KeyHolderRequest,
  isValue: (value: unknown) => value is T,
): Promise<T> => {
  const reply: unknown = await chrome.runtime.sendMessage(request);
  if (!isReply(reply)) {
    throw new Error("No reply");
  }
  return replyValue(reply, isValue);
};

const showError = (error: unknown): void => {
  if (errorLine !== null) {
    errorLine.textContent = error instanceof Error ? error.message : String(error);
  }
};

const element = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  properties: Partial<HTMLElementTagNameMap[K]> = {},
): HTMLElementTagNameMap[K] => Object.assign(document.createElement(tag), properties);

/** Renders a form whose submit handler gets the named field values. */
const form = (
  fields: readonly { readonly name: string; readonly label: string; readonly type: string }[],
  submitLabel: string,
  onSubmit: (values: ReadonlyMap<string, string>) => Promise<void>,
): HTMLFormElement => {
  const result = element("form");
  for (const field of fields) {
    const input = element("input", { name: field.name, type: field.type, required: true });
    input.setAttribute("aria-label", field.label);
    input.placeholder = field.label;
    result.append(input);
  }
  result.append(element("button", { type: "submit", textContent: submitLabel }));
  result.addEventListener("submit", (event) => {
    event.preventDefault();
    showError("");
    const data = new FormData(result);
    const values = new Map(
      fields.map((field) => {
        const value = data.get(field.name);
        return [field.name, typeof value === "string" ? value : ""];
      }),
    );
    onSubmit(values).catch(showError);
  });
  return result;
};

const field = (values: ReadonlyMap<string, string>, name: string): string => values.get(name) ?? "";

let render: (status: VaultStatus) => void = () => {};

const refresh = async (): Promise<void> => {
  render(await send({ target: "background", type: "status" }, isVaultStatus));
};

const signInView = (): Node =>
  form(
    [{ name: "handle", label: "Your handle, e.g. alice.example.com", type: "text" }],
    "Sign in",
    async (values) => {
      render(
        await send(
          { target: "background", type: "signIn", identifier: field(values, "handle").trim() },
          isVaultStatus,
        ),
      );
    },
  );

const showSecretKey = (secretKey: string): void => {
  app?.replaceChildren(
    element("p", {
      textContent:
        "Your secret key. Save it somewhere safe: you need it, with your password, on every new device.",
    }),
    element("code", { textContent: secretKey }),
    element("button", { textContent: "I've saved it" }),
  );
  app?.querySelector("button")?.addEventListener("click", () => {
    refresh().catch(showError);
  });
};

const createView = (): Node =>
  form(
    [
      { name: "password", label: "Choose a master password", type: "password" },
      { name: "confirm", label: "Repeat the master password", type: "password" },
    ],
    "Create vault",
    async (values) => {
      if (field(values, "password") !== field(values, "confirm")) {
        throw new Error("The passwords don't match");
      }
      showSecretKey(
        await send(
          { target: "keyHolder", type: "createAccount", password: field(values, "password") },
          isString,
        ),
      );
    },
  );

const unlockView = (status: VaultStatus): Node => {
  const fields = [{ name: "password", label: "Master password", type: "password" }];
  if (!status.hasSecretKey) {
    fields.push({ name: "secretKey", label: "Secret key", type: "text" });
  }
  return form(fields, "Unlock", async (values) => {
    render(
      await send(
        {
          target: "keyHolder",
          type: "unlock",
          password: field(values, "password"),
          secretKey: status.hasSecretKey ? undefined : field(values, "secretKey"),
        },
        isVaultStatus,
      ),
    );
  });
};

const unlockedView = (status: VaultStatus): Node => {
  const lockButton = element("button", { textContent: "Lock" });
  lockButton.addEventListener("click", () => {
    send({ target: "background", type: "lock" }, isUndefined).then(refresh).catch(showError);
  });
  const container = element("div");
  container.append(
    element("p", { textContent: `Unlocked: ${status.did ?? ""}` }),
    element("p", {
      textContent: status.signedIn
        ? "Connected to your PDS."
        : "Offline: not connected to your PDS.",
    }),
    lockButton,
  );
  return container;
};

render = (status: VaultStatus): void => {
  let view: Node;
  if (status.unlocked) {
    view = unlockedView(status);
  } else if (status.hasAccount) {
    view = unlockView(status);
  } else if (status.signedIn) {
    view = createView();
  } else {
    view = signInView();
  }
  app?.replaceChildren(view);
};

try {
  await refresh();
} catch (error) {
  showError(error);
}
