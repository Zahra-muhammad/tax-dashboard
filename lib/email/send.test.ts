import { describe, expect, it, vi } from "vitest";
import { deliverQueued, senderFrom, type OutboxStore, type Transport } from "./send";

function fakes() {
  const store: OutboxStore = {
    queued: vi.fn(async () => [{ id: "1", to_addresses: ["a@client.test"], cc_addresses: [], subject: "s", html: "h" }]),
    markSent: vi.fn(async () => undefined),
    markFailed: vi.fn(async () => undefined),
  };
  const transport: Transport = { send: vi.fn(async () => ({})) };
  return { store, transport };
}

describe("email safety switch", () => {
  it("sends nothing at all while EMAIL_LIVE is off", async () => {
    const { store, transport } = fakes();
    const result = await deliverQueued(store, transport, { live: false, from: "x@finapt.test" });
    expect(result).toEqual({ sent: 0, failed: 0 });
    expect(transport.send).not.toHaveBeenCalled();
    expect(store.queued).not.toHaveBeenCalled();
  });

  it("sends queued emails once switched on, and records failures", async () => {
    const { store, transport } = fakes();
    expect(await deliverQueued(store, transport, { live: true, from: "x@finapt.test" })).toEqual({ sent: 1, failed: 0 });
    expect(store.markSent).toHaveBeenCalledWith("1");

    const failing: Transport = { send: vi.fn(async () => ({ error: "bounced" })) };
    expect(await deliverQueued(store, failing, { live: true, from: "x@finapt.test" })).toEqual({ sent: 0, failed: 1 });
    expect(store.markFailed).toHaveBeenCalledWith("1", "bounced");
  });
});

describe("sender name and reply-to (Settings → General)", () => {
  it("puts the sender name from Settings on the EMAIL_FROM address", () => {
    expect(senderFrom("FinApt Tax <tax@finapt.test>", "FinApt Group Tax")).toBe('"FinApt Group Tax" <tax@finapt.test>');
    expect(senderFrom("tax@finapt.test", "FinApt Tax")).toBe('"FinApt Tax" <tax@finapt.test>');
    expect(senderFrom("FinApt Tax <tax@finapt.test>", null)).toBe("FinApt Tax <tax@finapt.test>");
    // a name can't smuggle in another address or header
    expect(senderFrom("tax@finapt.test", '  Evil" <x@y>\r\nBcc: z@z ')).toBe('"Evil x@yBcc: z@z" <tax@finapt.test>');
  });

  it("sends with the reply-to address from Settings", async () => {
    const { store, transport } = fakes();
    await deliverQueued(store, transport, { live: true, from: "x@finapt.test", replyTo: "accounts@finapt.test" });
    expect(transport.send).toHaveBeenCalledWith(expect.objectContaining({ replyTo: "accounts@finapt.test" }));
  });

  it("never sends an email without its attachment (e.g. the invoice PDF): it is marked failed instead", async () => {
    const { store, transport } = fakes();
    store.queued = vi.fn(async () => [{ id: "2", to_addresses: ["a@client.test"], cc_addresses: [], subject: "Invoice", html: "h", missingAttachment: "FA-INV-2026-0001.pdf" }]);
    expect(await deliverQueued(store, transport, { live: true, from: "x@finapt.test" })).toEqual({ sent: 0, failed: 1 });
    expect(transport.send).not.toHaveBeenCalled();
    expect(store.markFailed).toHaveBeenCalledWith("2", expect.stringContaining("FA-INV-2026-0001.pdf"));
  });
});
