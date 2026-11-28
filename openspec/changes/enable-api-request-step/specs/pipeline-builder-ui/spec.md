## ADDED Requirements

### Requirement: API request config panel
The API request config panel SHALL show method, URL, headers as key-value rows, a JSON body template (hidden for GET), a timeout, and a "Fail on error status" switch. Header values and the URL MUST offer the organization's secret names, inserting `{{secrets.NAME}}`. The panel MUST warn when the URL is not HTTPS.

#### Scenario: Insert a secret
- **WHEN** a user picks `SEARCH_KEY` from the secret menu in a header value
- **THEN** the value becomes `{{secrets.SEARCH_KEY}}`

#### Scenario: Plain HTTP URL
- **WHEN** a user enters `http://api.example.com`
- **THEN** the panel warns that only HTTPS is allowed outside local development
