type LLMCategorizationErrorOptions = {
  originalError?: Error;
  reason?: string;
  retryable?: boolean;
  details?: Record<string, unknown>;
};

export class LLMCategorizationError extends Error {
  public originalError?: Error;
  public reason?: string;
  public retryable: boolean;
  public details?: Record<string, unknown>;
  public override cause?: unknown;

  constructor(message: string, options: LLMCategorizationErrorOptions = {}) {
    super(message);
    this.name = "LLMCategorizationError";
    this.originalError = options.originalError;
    this.reason = options.reason;
    this.retryable = options.retryable ?? true;
    this.details = options.details;
    this.cause = options.originalError;
  }
}
