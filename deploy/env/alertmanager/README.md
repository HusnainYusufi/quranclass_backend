Secrets for Alertmanager, one value per file, no trailing newline, mode 0400:

- `smtp_password`: password of the alerts mailbox (`smtp_auth_username` in deploy/monitoring/alertmanager/alertmanager.yml).
- `chat_webhook_url`: Slack-compatible incoming webhook URL for pages.

The files are ignored by git. See docs/ops/observability.md.
