import { describe, expect, it, vi } from 'vitest';
import { dispatchProtocolEvent } from '@electron/gateway/event-dispatch';
import { GatewayEventType } from '@electron/gateway/protocol';

describe('gateway event dispatch', () => {
  it('keeps legacy channel status protocol events mapped', () => {
    const emit = vi.fn();
    const payload = {
      channelId: 'telegram',
      accountId: 'default',
      running: true,
    };

    dispatchProtocolEvent({ emit }, 'channel.status', payload);

    expect(emit).toHaveBeenCalledWith('channel:status', payload);
  });

  it('maps official OpenClaw channel status events to the host channel status event', () => {
    const emit = vi.fn();
    const payload = {
      channelId: 'telegram',
      accountId: 'default',
      running: true,
    };

    dispatchProtocolEvent({ emit }, GatewayEventType.CHANNEL_STATUS_CHANGED, payload);

    expect(emit).toHaveBeenCalledWith('channel:status', payload);
  });
});
