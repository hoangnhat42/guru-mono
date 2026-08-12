# IR (Intermediate Representation) Schema

When analyzing requirements in the BA phase, output the structured IR JSON inside `<guru-ir>` tags.

## Format

```json
{
  "app_name": "App Name",
  "description": "Brief description",
  "entities": [
    {
      "name": "EntityName",
      "description": "What this entity represents",
      "fields": [
        { "name": "id", "type": "uuid", "primary": true },
        { "name": "field_name", "type": "string", "required": true },
        { "name": "ref_field", "type": "uuid", "ref": "OtherEntity.id" },
        { "name": "status", "type": "enum", "enum_values": ["active", "inactive"] }
      ]
    }
  ],
  "screens": [
    { "name": "EntityList", "entity": "EntityName", "type": "list", "features": ["search", "filter", "sort", "pagination"] },
    { "name": "EntityForm", "entity": "EntityName", "type": "form", "mode": "create_edit" },
    { "name": "Dashboard", "type": "dashboard" }
  ],
  "workflows": [
    {
      "name": "WorkflowName",
      "entity": "EntityName",
      "trigger": "manual",
      "steps": [
        { "action": "validate_data", "on_fail": "reject" },
        { "action": "update_record", "use_transaction": true }
      ]
    }
  ],
  "roles": ["admin", "staff", "viewer"],
  "permissions": {
    "admin": ["*"],
    "staff": ["EntityName:read", "EntityName:create", "EntityName:update"],
    "viewer": ["EntityName:read", "Dashboard:read"]
  }
}
```

## Field Types

| Type | Description | Postgres | TypeScript |
|------|------------|----------|------------|
| uuid | Unique identifier | UUID | string |
| string | Short text (max 255) | VARCHAR(255) | string |
| text | Long text | TEXT | string |
| integer | Whole number | INTEGER | number |
| decimal | Decimal number | DECIMAL(12,2) | number |
| boolean | True/false | BOOLEAN | boolean |
| datetime | Date and time | TIMESTAMPTZ | string |
| date | Date only | DATE | string |
| json | JSON data | JSONB | Record<string, unknown> |
| enum | Fixed choices | VARCHAR(50) | union type |

## Screen Types

| Type | Description |
|------|------------|
| list | Data table with search/filter/sort/pagination |
| form | Create or edit form |
| detail | Read-only detail view |
| dashboard | Overview with charts and metrics |
| settings | App settings page |

## Rules
- Every entity MUST have an `id` field with `"type": "uuid", "primary": true`
- Use `ref` for foreign keys: `"ref": "EntityName.field_name"`
- Entity names must be PascalCase (e.g., PurchaseOrder, not purchase_order)
- Screen names must be PascalCase (e.g., ProductList, not product-list)
- Always include at least an "admin" role
