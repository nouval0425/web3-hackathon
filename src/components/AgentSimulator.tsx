"use client";

import { useState } from "react";
import { amountText, normalizeGlCodes, type Intent, type Snapshot } from "@/lib/workspace";

type Preset = readonly [
  label: string,
  amount: number,
  glCode: string,
  vendorName: string,
  expectedRule: string,
];

const presets: readonly Preset[] = [
  ["Infrastructure", 4.5, "6110", "Helius RPC Node", "Zone 1 auto-approve (< $10, whitelisted, allowed GL)"],
  ["Inference", 45, "6120", "OpenAI Inference Gateway", "Zone 2 soft-block ($10 to $200 threshold)"],
  ["Restricted GL", 8, "6140", "GrowthAds Marketing Agency", "Zone 2 soft-block (GL 6140 outside CC-ENG policy)"],
  ["Unknown vendor", 15, "6199", "Unknown Node", "Zone 2 soft-block (unwhitelisted vendor, 6199 fallback)"],
  ["Hard cap", 500, "6110", "Helius RPC Node", "Zone 3 hard-block (> $200 cap, triggers emergency freeze)"],
];

type AgentSimulatorProps = {
  s: Snapshot;
  submit: (intent: Intent, burst: boolean) => void;
  busy: boolean;
  live: boolean;
};

export function AgentSimulator({ s, submit, busy, live }: AgentSimulatorProps) {
  function buildPreset(index: number): Intent {
    const [, amount, gl_code, vendor_name] = presets[index];
    const vendor = s.vendors.find((item) => item.vendor_name === vendor_name);
    return {
      amount,
      gl_code,
      vendor_name,
      vendor_address: vendor?.vendor_address ?? (live ? "" : "Demo" + "9".repeat(39)),
      intent_text: `Pay ${vendor_name} invoice`,
    };
  }

  const [selected, setSelected] = useState(0);
  const [customIntent, setCustomIntent] = useState<Intent | null>(null);
  const value = customIntent ?? buildPreset(selected);

  function updateField(patch: Partial<Intent>) {
    setCustomIntent({ ...value, ...patch });
    setSelected(-1);
  }

  const activePreset = selected >= 0 ? presets[selected] : null;
  const allowedGlCodes = normalizeGlCodes(s.policy.allowed_gl_codes);

  return (
    <section
      aria-labelledby="agent-simulator-heading"
      className="min-w-0 overflow-hidden rounded-md border border-sg-divider bg-sg-surface"
    >
      <div className="sg-dark-surface bg-sg-forest px-5 py-5 text-white sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-sg-forest-muted">
          <span>Agent simulator</span>
          <span
            className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-medium ${
              s.policy.is_frozen
                ? "border-red-300 bg-sg-hardblock-bg text-sg-hardblock"
                : "border-sg-forest-muted/40 bg-white/10 text-white"
            }`}
          >
            {s.policy.is_frozen ? "Frozen" : "Session policy"}
          </span>
        </div>

        <h2
          id="agent-simulator-heading"
          className="mt-3 break-words font-serif text-2xl font-normal leading-tight tracking-[-0.03em] text-white sm:text-[32px]"
        >
          {s.policy.agent_id}
        </h2>

        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs tabular-nums text-sg-forest-muted">
          <span>Cost center: {s.policy.cost_center}</span>
          <span aria-hidden="true">·</span>
          <span>{s.velocity} / 5 requests per minute</span>
        </div>
        <p className="mt-1.5 text-xs tabular-nums text-sg-forest-muted">
          Allowed GL: {allowedGlCodes.join(", ")}
        </p>
      </div>

      <form
        className="space-y-4 p-5 sm:p-6"
        onSubmit={(event) => {
          event.preventDefault();
          submit(value, false);
        }}
      >
        <fieldset className="space-y-2 border-0 p-0">
          <legend className="text-[13px] font-semibold text-sg-primary">Payment scenario</legend>
          <div className="flex flex-wrap gap-2">
            {presets.map(([name], index) => {
              const isSelected = selected === index;
              return (
                <button
                  key={name}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => {
                    setSelected(index);
                    setCustomIntent(null);
                  }}
                  className={`inline-flex min-h-[44px] items-center rounded border px-3 py-2 text-xs font-medium transition-colors duration-150 ${
                    isSelected
                      ? "border-sg-accent bg-sg-accent-soft text-sg-accent-ink"
                      : "border-sg-control bg-sg-surface text-sg-primary hover:bg-sg-hover active:bg-sg-active"
                  }`}
                >
                  {name}
                </button>
              );
            })}
          </div>
          {activePreset && (
            <p className="text-xs text-sg-secondary">
              <span className="font-medium tabular-nums text-sg-primary">
                ${amountText(activePreset[1])} USDC
              </span>{" "}
              ({activePreset[2]}): {activePreset[4]}.
            </p>
          )}
        </fieldset>

        <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-12 md:grid-cols-1 lg:grid-cols-12">
          <div className="sm:col-span-7 md:col-span-1 lg:col-span-7">
            <label htmlFor="sim-vendor-name" className="mb-1 block text-[13px] font-semibold text-sg-primary">
              Vendor name
            </label>
            <input
              id="sim-vendor-name"
              required
              maxLength={80}
              value={value.vendor_name}
              onChange={(event) => updateField({ vendor_name: event.target.value })}
              className="sg-input"
            />
          </div>

          <div className="sm:col-span-5 md:col-span-1 lg:col-span-5">
            <label htmlFor="sim-amount" className="mb-1 block text-[13px] font-semibold text-sg-primary">
              Amount (USDC)
            </label>
            <input
              id="sim-amount"
              type="number"
              min="0.000001"
              max="999999.999999"
              step="0.000001"
              required
              value={value.amount || ""}
              onChange={(event) => updateField({ amount: Number(event.target.value) })}
              className="sg-input tabular-nums"
            />
          </div>
        </div>

        <details className="rounded border border-sg-divider bg-sg-canvas px-3.5 py-1">
          <summary className="flex min-h-[44px] items-center text-[13px] font-medium text-sg-secondary hover:text-sg-primary">
            Payment details
          </summary>
          <div className="space-y-3 pb-3 pt-1">
            <div>
              <label htmlFor="sim-vendor-address" className="mb-1 block text-[13px] font-semibold text-sg-primary">
                Vendor token account
              </label>
              <input
                id="sim-vendor-address"
                required={live}
                value={value.vendor_address}
                onChange={(event) => updateField({ vendor_address: event.target.value })}
                placeholder="Provisioned SPL USDC token account"
                className="sg-input font-mono text-xs"
              />
            </div>

            <div>
              <label htmlFor="sim-gl-code" className="mb-1 block text-[13px] font-semibold text-sg-primary">
                GL code
              </label>
              <input
                id="sim-gl-code"
                required
                pattern="6[0-9]{3}"
                value={value.gl_code}
                onChange={(event) => updateField({ gl_code: event.target.value })}
                className="sg-input font-mono tabular-nums"
              />
            </div>

            <div>
              <label htmlFor="sim-intent-text" className="mb-1 block text-[13px] font-semibold text-sg-primary">
                Payment intent
              </label>
              <input
                id="sim-intent-text"
                required
                value={value.intent_text}
                onChange={(event) => updateField({ intent_text: event.target.value })}
                className="sg-input"
              />
            </div>

            <p className="text-xs text-sg-secondary">
              Allowed accounts: {allowedGlCodes.join(", ")}
            </p>
          </div>
        </details>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button type="submit" className="sg-btn-primary" disabled={busy || s.policy.is_frozen}>
            Run payment
          </button>
          <button
            type="button"
            className="sg-btn"
            disabled={busy || s.policy.is_frozen}
            onClick={() => submit(buildPreset(0), true)}
          >
            Run velocity burst
          </button>
        </div>
      </form>
    </section>
  );
}
