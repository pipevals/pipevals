## MODIFIED Requirements

### Requirement: Delete org-scoped template
The system SHALL expose `DELETE /api/templates/:id` to delete a template. The system SHALL only allow deletion of templates where `organizationId` matches the user's active organization. Built-in templates (`organizationId = NULL`) SHALL NOT be deletable via this endpoint. A successful delete MUST respond `204 No Content` with an empty body. The endpoint SHALL require write permission and return 403 for guest users.

#### Scenario: Guest tries to delete template
- **WHEN** a guest user sends `DELETE /api/templates/[id]`
- **THEN** the system returns 403 with `{ error: "Insufficient permissions" }`

#### Scenario: Delete org-scoped template
- **WHEN** an authenticated user sends `DELETE /api/templates/:id` for a template belonging to their org
- **THEN** the system returns 204 with no body and the template is removed

#### Scenario: Cannot delete built-in template
- **WHEN** an authenticated user sends `DELETE /api/templates/:id` for a built-in template
- **THEN** the system returns 403 with an error message

#### Scenario: Cannot delete another org's template
- **WHEN** an authenticated user sends `DELETE /api/templates/:id` for a template belonging to a different org
- **THEN** the system returns 404
