import { EmailDeliveryDisabledError } from "@ermes/core/installation";

/**
 * A paused store (delivery disabled, emergency pause or 24h cap reached) must
 * retain work without consuming failure retries. `defer` receives the error so
 * it can honour a longer retry delay (pause/cap errors carry retryAfterMs).
 */
export async function withDeliveryGate(input: {
  enabled: () => Promise<boolean>;
  run: () => Promise<void>;
  defer: (error: EmailDeliveryDisabledError) => Promise<void>;
}) {
  try {
    if (!(await input.enabled())) throw new EmailDeliveryDisabledError();
    await input.run();
  } catch (error) {
    if (!(error instanceof EmailDeliveryDisabledError)) throw error;
    await input.defer(error);
  }
}
