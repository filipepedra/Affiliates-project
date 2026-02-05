type LLMCategorizationErrorOptions = {
  originalError?: Error;
  reason?: string;
  retryable?: boolean;
};

export class LLMCategorizationError extends Error {
  public originalError?: Error;
  public reason?: string;
  public retryable: boolean;

  constructor(message: string, options: LLMCategorizationErrorOptions = {}) {
    super(message);
    this.name = "LLMCategorizationError";
    this.originalError = options.originalError;
    this.reason = options.reason;
    this.retryable = options.retryable ?? true;
  }
}
