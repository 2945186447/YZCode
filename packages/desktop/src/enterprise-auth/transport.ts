import { z } from "zod";

export class RequestFailure extends Error {
  constructor(
    readonly status: number,
    readonly errorCode: string | null = null,
  ) {
    super("Enterprise request failed");
  }
}

const responseSchema = z.object({ code: z.number(), data: z.unknown() });

/** Desktop enterprise API transport: no-store responses and abortable requests. */
export class EnterpriseApiTransport {
  private readonly requests = new Set<AbortController>();

  constructor(
    private readonly options: {
      baseUrl: string;
      desktopVersion: string;
      timeoutMs?: number;
      fetch?: typeof fetch;
    },
  ) {}

  private timeoutSignal(): AbortSignal {
    return AbortSignal.timeout(this.options.timeoutMs ?? 10_000);
  }

  cancel(): void {
    for (const controller of this.requests) controller.abort();
    this.requests.clear();
  }

  async revoke(token: string): Promise<void> {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const response = await (this.options.fetch ?? fetch)(
          `${this.options.baseUrl}/api/desktop/auth/logout`,
          {
            method: "POST",
            redirect: "error",
            cache: "no-store",
            headers: { Authorization: `Bearer ${token}` },
            signal: this.timeoutSignal(),
          },
        );
        await response.body?.cancel();
        if (response.ok || response.status === 401) return;
      } catch {
        /* 只在内存有界重试；不恢复已退出的凭据。 */
      }
    }
  }

  async request(path: string, token: string | null, body?: unknown): Promise<unknown> {
    const controller = new AbortController();
    this.requests.add(controller);
    try {
      const response = await (this.options.fetch ?? fetch)(
        `${this.options.baseUrl}/api/desktop/${path}`,
        {
          method: body === undefined ? "GET" : "POST",
          redirect: "error",
          cache: "no-store",
          headers: {
            Accept: "application/json",
            "X-YZCode-Desktop-Version": this.options.desktopVersion,
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          signal: AbortSignal.any([controller.signal, this.timeoutSignal()]),
        },
      );
      if (!response.ok) {
        const detail = z
          .object({
            data: z
              .object({ errorCode: z.string().max(128).optional() })
              .nullable()
              .optional(),
          })
          .safeParse(await response.json().catch(() => null));
        throw new RequestFailure(
          response.status,
          detail.success ? (detail.data.data?.errorCode ?? null) : null,
        );
      }
      const payload = responseSchema.parse(await response.json());
      if (payload.code !== 0) throw new RequestFailure(payload.code);
      return payload.data;
    } finally {
      this.requests.delete(controller);
    }
  }
}
