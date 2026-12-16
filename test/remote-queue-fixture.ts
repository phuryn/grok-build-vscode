import { effortHost } from "./effort-harness";

export const deliveryId = (name: string) => `queue-delivery-${name}`;

export function queueDeliveryHost() {
  const h = effortHost();
  const uplink = h.sidebar.uplink;
  uplink.queueDeliveryAvailable = true;
  uplink.hasQueueSubmit = (id: string) => id === "viewer" && uplink.queueDeliveryAvailable;
  return {
    ...h,
    submit: (submissionId: string, text: string, chipIds: string[] = [], steerNow = false) => h.receive({
      type: "queueSubmit", text, chipIds, submissionId: deliveryId(submissionId), sessionId: h.sessionId, ...(steerNow ? { steerNow } : {}),
    }),
    disableQueueSubmit: () => { uplink.queueDeliveryAvailable = false; },
  };
}

export type QueueHost = ReturnType<typeof queueDeliveryHost>;
