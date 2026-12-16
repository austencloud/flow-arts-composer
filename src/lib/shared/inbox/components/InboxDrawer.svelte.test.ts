import { flushSync } from "svelte";
import { render } from "vitest-browser-svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Message } from "#lib/shared/messaging/domain/models/message-models.js";
import type { ConversationPreview } from "#lib/shared/messaging/domain/models/conversation-models.js";
import { createReactiveAccountDouble } from "#test-helpers/inbox/reactive-account-double.svelte.js";
import { inboxState } from "../state/inbox-state.svelte";
import InboxDrawer from "./InboxDrawer.svelte";

interface MessageListener {
  conversationId: string;
  emit: (messages: Message[]) => void;
  active: boolean;
}

const mocks = vi.hoisted(() => ({
  listeners: [] as MessageListener[],
  getConversation: vi.fn(),
  markAsRead: vi.fn(),
  handleModuleChange: vi.fn(),
  markAllNotificationsRead: vi.fn(),
  putDraft: vi.fn(),
  account: null as ReturnType<typeof createReactiveAccountDouble> | null,
}));

/** The drawer reads the signed-in account through this double. */
function account(): ReturnType<typeof createReactiveAccountDouble> {
  if (!mocks.account) throw new Error("The account double is not set up");
  return mocks.account;
}

vi.mock("#lib/shared/application/get-haptic-feedback.js", () => ({
  getHapticFeedback: () => ({ trigger: vi.fn() }),
}));

vi.mock("#lib/shared/auth/state/auth-state.svelte.js", () => ({
  authState: {
    get user() {
      return account().authState.user;
    },
    get isAdmin() {
      return account().authState.isAdmin;
    },
    isFullAccount: true,
    loading: false,
    initialized: true,
  },
  isAdmin: () => false,
  isEffectiveAdmin: () => false,
  isLoading: () => false,
  isInitialized: () => true,
  getUser: () => ({ uid: "current-user" }),
  getUserState: () => ({ user: { uid: "current-user" } }),
  getEffectiveUserId: () => "current-user",
  getEffectiveRole: () => "user",
  getRole: () => "user",
  awaitAuthSettled: async () => undefined,
}));

vi.mock("#lib/shared/debug/state/user-preview-state.svelte.js", () => ({
  userPreviewState: { isActive: false, data: {} },
  isPreviewReadOnly: () => false,
  getEffectiveUserId: (userId: string | null) => userId,
  getEffectiveDisplayName: (name: string | null) => name,
  getEffectivePhotoURL: (url: string | null) => url,
}));

vi.mock("#lib/shared/feedback/services/notifier.js", () => ({
  notificationService: {
    markAllAsRead: mocks.markAllNotificationsRead,
    subscribeToNotifications: () => () => undefined,
  },
}));

vi.mock("#lib/shared/messaging/services/conversation-manager.js", () => ({
  conversationService: {
    getConversation: mocks.getConversation,
    markAllAsRead: vi.fn(),
  },
}));

vi.mock("#lib/shared/messaging/services/messenger.js", () => ({
  messagingService: {
    // Records every listener so a test can emit from one the drawer should
    // already have torn down.
    subscribeToMessages(
      conversationId: string,
      callback: (messages: Message[]) => void
    ) {
      const listener: MessageListener = {
        conversationId,
        emit: callback,
        active: true,
      };
      mocks.listeners.push(listener);
      return () => {
        listener.active = false;
      };
    },
    subscribeToTyping: () => () => undefined,
    markAsRead: mocks.markAsRead,
    setTyping: vi.fn(async () => undefined),
  },
}));

vi.mock(
  "#lib/shared/navigation-coordinator/navigation-coordinator.svelte.js",
  () => ({
    moduleSections: () => [],
    handleSectionChange: vi.fn(),
    handleModuleChange: mocks.handleModuleChange,
  })
);

vi.mock("../get-message-delivery-repository", () => ({
  getMessageDeliveryRepository: () => ({
    listDrafts: async () => [],
    listOutbox: async () => [],
    getDraft: async () => undefined,
    putDraft: async (...args: unknown[]) => mocks.putDraft(...args),
    deleteDraft: async () => undefined,
    putOutbox: async () => undefined,
    deleteOutbox: async () => undefined,
    promoteDraftToOutbox: async () => undefined,
    purgeUser: async () => undefined,
  }),
}));

vi.mock("../get-message-delivery-coordinator", () => ({
  getMessageDeliveryCoordinator: () => ({ deliver: async () => undefined }),
}));

vi.mock("#lib/shared/application/get-error-handler.js", () => ({
  getErrorHandler: () => ({ showUserError: vi.fn() }),
}));

vi.mock("#lib/shared/browse/get-browse-loader.js", () => ({
  getBrowseLoader: () => ({}),
}));

vi.mock("#lib/shared/qr/get-short-code-manager.js", () => ({
  getShortCodeManager: () => ({ createShortCode: vi.fn() }),
}));

vi.mock("#lib/shared/messaging/get-message-image-sender.js", () => ({
  getMessageImageSender: () => ({
    send: vi.fn(() => ({ promise: Promise.resolve(), cancel: vi.fn() })),
  }),
}));

function preview(id: string, name: string): ConversationPreview {
  return {
    id,
    type: "direct",
    otherParticipant: {
      userId: `${id}-other`,
      displayName: name,
      username: name.toLowerCase(),
      joinedAt: new Date("2026-07-01T12:00:00Z"),
    },
    unreadCount: 0,
    updatedAt: new Date("2026-07-28T12:00:00Z"),
  } as ConversationPreview;
}

function conversation(id: string, name: string) {
  return {
    id,
    type: "direct" as const,
    participants: ["current-user", `${id}-other`],
    participantInfo: {
      "current-user": {
        userId: "current-user",
        displayName: "Austen",
        joinedAt: new Date("2026-07-01T12:00:00Z"),
      },
      [`${id}-other`]: {
        userId: `${id}-other`,
        displayName: name,
        joinedAt: new Date("2026-07-01T12:00:00Z"),
      },
    },
    unreadCount: {},
    createdAt: new Date("2026-07-01T12:00:00Z"),
    updatedAt: new Date("2026-07-28T12:00:00Z"),
  };
}

function message(conversationId: string, content: string): Message {
  return {
    id: `${conversationId}-message`,
    conversationId,
    senderId: `${conversationId}-other`,
    senderName: "Them",
    content,
    createdAt: new Date("2026-07-28T12:00:00Z"),
    readBy: [],
  };
}

function listenerFor(conversationId: string): MessageListener {
  const listener = mocks.listeners.find(
    (entry) => entry.conversationId === conversationId
  );
  if (!listener) {
    throw new Error(`No message listener was opened for ${conversationId}`);
  }
  return listener;
}

/**
 * Clicked through the DOM rather than the browser driver: the drawer's own
 * entrance animation never settles in the runner, so the driver's
 * visible-enabled-stable wait times out on controls that are already present
 * and interactive.
 */
function clickByLabel(label: string | RegExp): void {
  const buttons = Array.from(document.querySelectorAll("button"));
  const target = buttons.find((button) => {
    const name = button.getAttribute("aria-label") ?? "";
    return typeof label === "string" ? name === label : label.test(name);
  });
  if (!target) {
    throw new Error(`No button matched ${label}`);
  }
  target.click();
  flushSync();
}

function openConversation(name: string): void {
  clickByLabel(new RegExp(`^Conversation with ${name}`));
}

describe("InboxDrawer thread subscriptions", () => {
  beforeEach(() => {
    mocks.account = createReactiveAccountDouble("current-user");
    mocks.listeners.length = 0;
    mocks.getConversation.mockReset();
    mocks.getConversation.mockImplementation(async (id: string) =>
      conversation(id, id === "conversation-a" ? "Paul" : "Morgan")
    );
    mocks.markAsRead.mockReset();
    mocks.putDraft.mockReset();
    mocks.markAsRead.mockResolvedValue(undefined);
    inboxState.close();
    inboxState.setConversations([
      preview("conversation-a", "Paul"),
      preview("conversation-b", "Morgan"),
    ]);
    inboxState.open("messages");
  });

  it("stops the previous thread's listener when another conversation opens", async () => {
    render(InboxDrawer);

    openConversation("Paul");
    await vi.waitFor(() => expect(listenerFor("conversation-a")).toBeTruthy());

    clickByLabel("Back to conversations");
    openConversation("Morgan");
    await vi.waitFor(() => expect(listenerFor("conversation-b")).toBeTruthy());

    expect(listenerFor("conversation-a").active).toBe(false);
  });

  it("keeps the open thread when a closed conversation receives a message", async () => {
    render(InboxDrawer);

    openConversation("Paul");
    await vi.waitFor(() => expect(listenerFor("conversation-a")).toBeTruthy());
    clickByLabel("Back to conversations");
    openConversation("Morgan");
    await vi.waitFor(() => expect(listenerFor("conversation-b")).toBeTruthy());

    listenerFor("conversation-b").emit([
      message("conversation-b", "Morgan's thread"),
    ]);
    // A message arriving in the conversation the user LEFT must not replace the
    // thread on screen. The stale listener used to call setMessages, so Paul's
    // message appeared inside Morgan's open thread.
    listenerFor("conversation-a").emit([
      message("conversation-a", "Paul's thread"),
    ]);

    await vi.waitFor(() => {
      expect(inboxState.messages.map((entry) => entry.content)).toEqual([
        "Morgan's thread",
      ]);
    });
  });

  it("ignores a conversation load that resolves after a newer selection", async () => {
    let releasePaul: (() => void) | undefined;
    const paulLoaded = new Promise<void>((resolve) => {
      releasePaul = resolve;
    });
    mocks.getConversation.mockImplementation(async (id: string) => {
      if (id === "conversation-a") await paulLoaded;
      return conversation(id, id === "conversation-a" ? "Paul" : "Morgan");
    });

    render(InboxDrawer);

    openConversation("Paul");
    openConversation("Morgan");
    await vi.waitFor(() => expect(listenerFor("conversation-b")).toBeTruthy());

    // The abandoned lookup finishes last. It must not select its conversation,
    // attach a listener, or mark a thread the user never reached as read.
    releasePaul?.();
    await paulLoaded;
    await vi.waitFor(() =>
      expect(mocks.getConversation).toHaveBeenCalledTimes(2)
    );

    expect(inboxState.selectedConversation?.id).toBe("conversation-b");
    expect(mocks.listeners.map((listener) => listener.conversationId)).toEqual([
      "conversation-b",
    ]);
    expect(mocks.markAsRead.mock.calls.flat()).toEqual(["conversation-b"]);
  });

  it("drops a conversation load that finishes after another account signs in", async () => {
    let releasePaul: (() => void) | undefined;
    const paulLoaded = new Promise<void>((resolve) => {
      releasePaul = resolve;
    });
    mocks.getConversation.mockImplementation(async (id: string) => {
      if (id === "conversation-a") await paulLoaded;
      return conversation(id, "Paul");
    });

    render(InboxDrawer);
    openConversation("Paul");

    // The account changes while the lookup is still in flight — the delivery
    // state is now someone else's, so this thread is nobody's.
    account().setAccount("second-user");
    flushSync();
    releasePaul?.();
    await paulLoaded;
    await vi.waitFor(() =>
      expect(mocks.getConversation).toHaveBeenCalledTimes(1)
    );

    expect(inboxState.selectedConversation).toBeNull();
    expect(mocks.listeners).toEqual([]);
    expect(mocks.markAsRead).not.toHaveBeenCalled();
  });

  it("drops the open thread when the signed-in account changes", async () => {
    render(InboxDrawer);

    openConversation("Paul");
    await vi.waitFor(() => expect(listenerFor("conversation-a")).toBeTruthy());

    account().setAccount("second-user");
    flushSync();

    await vi.waitFor(() => {
      expect(listenerFor("conversation-a").active).toBe(false);
      expect(inboxState.selectedConversation).toBeNull();
    });
  });

  it("ignores a snapshot that arrives after sign-out", async () => {
    render(InboxDrawer);

    openConversation("Paul");
    await vi.waitFor(() => expect(listenerFor("conversation-a")).toBeTruthy());
    listenerFor("conversation-a").emit([
      message("conversation-a", "Read before sign-out"),
    ]);
    await vi.waitFor(() => expect(inboxState.messages).toHaveLength(1));

    account().setAccount(null);
    flushSync();

    // A snapshot still in flight when the session ended must not repopulate the
    // signed-out inbox.
    listenerFor("conversation-a").emit([
      message("conversation-a", "Arrived after sign-out"),
    ]);
    flushSync();

    expect(inboxState.messages).toEqual([]);
    expect(inboxState.selectedConversation).toBeNull();
  });

  it("keeps the live listener when the same conversation is reopened", async () => {
    render(InboxDrawer);

    openConversation("Paul");
    await vi.waitFor(() => expect(mocks.listeners).toHaveLength(1));
    clickByLabel("Back to conversations");
    openConversation("Paul");
    await vi.waitFor(() => expect(mocks.listeners).toHaveLength(2));

    // Both listeners share one conversation id, which is also the messenger's
    // subscription key. Tearing the first one down must not take the live one
    // with it.
    const [first, second] = mocks.listeners;
    expect(first?.active).toBe(false);
    expect(second?.active).toBe(true);

    second?.emit([message("conversation-a", "Still delivering")]);
    await vi.waitFor(() => {
      expect(inboxState.messages.map((entry) => entry.content)).toEqual([
        "Still delivering",
      ]);
    });
  });

  it("stops listening when the inbox closes", async () => {
    render(InboxDrawer);

    openConversation("Paul");
    await vi.waitFor(() => expect(listenerFor("conversation-a")).toBeTruthy());

    clickByLabel("Close inbox");

    await vi.waitFor(() => {
      expect(listenerFor("conversation-a").active).toBe(false);
    });
  });

  // Closing the inbox clears the selected conversation, and the composer's
  // cleanup then asks which thread it was bound to. On the live site that read
  // threw and replaced the whole app with the "Initialization Failed" screen,
  // whatever page was open behind the inbox (2026-12-15).
  it.each([
    ["the close button", () => clickByLabel("Close inbox")],
    ["the back button", () => clickByLabel("Back to conversations")],
    [
      "a click outside",
      () => document.querySelector<HTMLElement>(".drawer-overlay")?.click(),
    ],
  ])("leaves a thread with a half-typed reply by %s", async (_name, leave) => {
    const errors: string[] = [];
    const onError = (event: ErrorEvent) => {
      errors.push(event.message);
    };
    const onRejection = (event: PromiseRejectionEvent) => {
      errors.push(String(event.reason));
    };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);

    try {
      render(InboxDrawer);
      openConversation("Paul");
      await vi.waitFor(() =>
        expect(document.querySelector("textarea")?.disabled).toBe(false)
      );
      // Let the saved-draft read finish; text typed before it is not kept.
      await new Promise((resolve) => setTimeout(resolve, 50));

      const box = document.querySelector("textarea");
      if (!box) throw new Error("The reply box was not rendered");
      box.value = "half a reply";
      box.dispatchEvent(new InputEvent("input", { bubbles: true }));
      flushSync();

      leave();
      await vi.waitFor(() =>
        expect(document.querySelector("textarea")).toBeNull()
      );
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(errors).toEqual([]);
      expect(mocks.putDraft).toHaveBeenCalledWith(
        expect.objectContaining({
          conversationId: "conversation-a",
          content: "half a reply",
        })
      );
    } finally {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    }
  });
});
