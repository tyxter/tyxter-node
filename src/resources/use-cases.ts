import type { UseCaseChecklistResponse } from '../contracts.js';
import type { HttpClient } from '../client.js';

export class UseCasesResource {
  constructor(private readonly http: HttpClient) {}

  /**
   * Reads what the account still needs before a use case can run, including during credit
   * exhaustion. `useCase` is the slug of the use case's guide, such as
   * `send-a-marketing-campaign-from-your-app`.
   */
  async retrieveChecklist(useCase: string): Promise<UseCaseChecklistResponse> {
    return this.http.request<UseCaseChecklistResponse>(
      'GET',
      `/v1/use-cases/${encodeURIComponent(useCase)}/checklist`,
    );
  }
}
