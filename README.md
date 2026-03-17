# MoonDrop

Bulk airdrop tokens to a list of wallets from a CSV file, powered by the MoonPay CLI (`mp`).

## Requirements

- Node.js (no npm install needed — zero dependencies)
- MoonPay CLI (`mp`) installed and authenticated

## CSV Format

```csv
address,amount
7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU,1.5
9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM,2.0
```

## Commands

### Preview an airdrop (dry run)

```bash
node index.js preview --file sample.csv --wallet main --token USDC --chain solana
```

Shows recipient list, total amount, and current wallet balances. No tokens are sent.

### Execute an airdrop

```bash
node index.js drop --file sample.csv --wallet main --token USDC --chain solana
```

Resolves the token, checks your balance, asks for confirmation, then sends transfers one by one with a progress bar and 500ms rate limiting between each transfer.

### Check last airdrop status

```bash
node index.js status
```

Displays per-recipient success/failure from the most recent airdrop.

## How It Works

1. **Token resolution** — `mp token search --query TOKEN --chain CHAIN --json`
2. **Balance check** — `mp token balance list --wallet W --chain CHAIN --json`
3. **Transfer loop** — `mp token transfer --wallet W --chain CHAIN --to ADDR --token TOKEN --amount AMT --json`

All MoonPay CLI calls use `--json` for structured output, parsed via `execSync`.
