/**
 * SurveyAnalytica Clickstream Web SDK — TypeScript declarations
 */

export interface SAClickstreamOptions {
  /**
   * The base URL of your SurveyAnalytica backend (required).
   * Example: "https://api.surveyanalytica.com"
   */
  saEndpoint: string;

  /**
   * Root domain for cross-subdomain cookie sharing (optional).
   * Example: "surveyanalytica.com" — cookie will be set as domain=.surveyanalytica.com
   * so it is accessible from app.surveyanalytica.com, www.surveyanalytica.com, etc.
   */
  rootDomain?: string;

  /**
   * Automatically track page views via history.pushState / popstate.
   * Defaults to true. Set to false to disable and call page() manually.
   */
  autoPage?: boolean;
}

export interface SAClickstreamClient {
  /**
   * Initialize the SDK. Must be called before any other method.
   *
   * @param workflowId - The SA workflow ID to route events to.
   * @param apiKey     - Your SA API key (sent as `code` header).
   * @param options    - Configuration options (saEndpoint is required).
   */
  init(workflowId: string, apiKey: string, options: SAClickstreamOptions): void;

  /**
   * Track a custom behavioral event.
   *
   * @param event      - The event name (e.g. "button_click", "form_submit").
   * @param properties - Arbitrary key/value properties to attach to the event.
   */
  track(event: string, properties?: Record<string, unknown>): void;

  /**
   * Track a page view. Called automatically on navigation when autoPage is true.
   * Captures page path, URL, title, and referrer automatically.
   *
   * @param properties - Additional properties to merge into the page_view event.
   */
  page(properties?: Record<string, unknown>): void;

  /**
   * Identify the current visitor as a known contact.
   * Emits a uid_transition event from the anonymous ID to the provided contactId,
   * stores the contactId, and flushes the event queue immediately.
   *
   * @param contactId - The known contact/user identifier.
   */
  identify(contactId: string): void;

  /**
   * Set tracking consent.
   * - setConsent(false): emits a consent_rejected event, flushes immediately,
   *   and stops all future tracking for this session.
   * - setConsent(true): re-enables tracking (does not replay missed events).
   *
   * @param given - true to enable tracking, false to disable.
   */
  setConsent(given: boolean): void;
}

export declare const SAClickstream: SAClickstreamClient;
export default SAClickstream;
