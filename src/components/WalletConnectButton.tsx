"use client";

type WalletConnectButtonProps = {
  wallet: string;
  onClick: () => void;
  busy: boolean;
};

export function WalletConnectButton({ wallet, onClick, busy }: WalletConnectButtonProps) {
  return (
    <button type="button" className="sg-btn-primary shrink-0" disabled={busy} onClick={onClick}>
      {wallet ? "Disconnect wallet" : "Connect CFO wallet"}
    </button>
  );
}
