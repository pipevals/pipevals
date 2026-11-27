## MODIFIED Requirements

### Requirement: List datasets
The system SHALL expose `GET /api/datasets` to list datasets in the authenticated user's active organization, using the shared pagination parameters and the `{ data, totalCount }` envelope. Each item MUST include the dataset's id, name, description, schema, organizationId, createdBy, itemCount, and timestamps. Results MUST be ordered by `createdAt` descending.

#### Scenario: List datasets
- **WHEN** an authenticated user sends `GET /api/datasets` and their organization has 3 datasets
- **THEN** the system returns 200 with `data` holding 3 dataset objects including item counts, and `totalCount: 3`

#### Scenario: Empty list
- **WHEN** an authenticated user's organization has no datasets
- **THEN** the system returns 200 with `{ "data": [], "totalCount": 0 }`

#### Scenario: Paged list
- **WHEN** an organization has 5 datasets and the user sends `GET /api/datasets?limit=2&offset=2`
- **THEN** `data` holds the third and fourth newest datasets and `totalCount` is 5
