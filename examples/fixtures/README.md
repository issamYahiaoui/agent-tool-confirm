# Model response fixtures

Chat Completions responses in the shape an OpenAI-compatible API returns, used by both example
backends to test their model adapter without a key or a network. The tests serve these files from a
local stub and check the request the adapter sends.

- `chat-completion-refund.json`: the model calls `refund_payment` for `cus_1002`, 15.00 EUR.
- `tools.json`: the tool definitions both backends send, generated from their Zod and Pydantic
  schemas. Both test suites check their own output against it, so the two stay identical.
