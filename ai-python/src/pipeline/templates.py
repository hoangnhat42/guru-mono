"""Pre-built application spec templates.

Provides complete AppSpec-compatible specs for common app types.
When a user's message matches a known template, the orchestrator
uses the pre-built spec instead of calling the spec generation LLM —
saving time and producing consistent, well-structured specs.

Usage:
    from src.pipeline.templates import match_template, get_template, list_templates

    slug = match_template("I want to build a todo app")  # → "todo"
    spec = get_template(slug)                            # → dict with full spec
"""
from __future__ import annotations

from typing import Optional

# Maps template slug → list of keyword triggers (case-insensitive)
_KEYWORD_MAP: dict[str, list[str]] = {
    "todo": [
        "todo app", "todo list", "task manager", "task management",
        "task tracker", "to-do", "to do app", "kanban todo",
    ],
    "blog": [
        "blog", "article platform", "cms", "content management",
        "blogging platform", "news site", "magazine",
    ],
    "crm": [
        "crm", "customer relationship", "sales pipeline", "lead tracker",
        "contact manager", "deal tracker", "sales crm",
    ],
    "ecommerce": [
        "ecommerce", "e-commerce", "online store", "online shop",
        "product catalog", "shopping cart", "marketplace",
    ],
}


def match_template(message: str) -> Optional[str]:
    """Return template slug if message matches a known template pattern.

    Only matches when the message is clearly requesting a specific known
    app type — not for generic requests like "build me an app".
    """
    lower = message.lower()
    for slug, keywords in _KEYWORD_MAP.items():
        if any(kw in lower for kw in keywords):
            return slug
    return None


def get_template(slug: str) -> Optional[dict]:
    """Return pre-built spec dict for a template slug, or None."""
    return _TEMPLATES.get(slug)


def list_templates() -> list[dict]:
    """Return metadata list for all available templates."""
    return [
        {
            "slug": "todo",
            "name": "Todo App",
            "description": "Task manager with categories, priorities, and due dates",
            "entities": 2,
            "screens": 4,
        },
        {
            "slug": "blog",
            "name": "Blog Platform",
            "description": "Posts, categories, comments, and content management",
            "entities": 3,
            "screens": 4,
        },
        {
            "slug": "crm",
            "name": "CRM",
            "description": "Contacts, companies, deals, and sales pipeline",
            "entities": 3,
            "screens": 5,
        },
        {
            "slug": "ecommerce",
            "name": "E-Commerce Store",
            "description": "Products, orders, customers, and inventory tracking",
            "entities": 4,
            "screens": 5,
        },
    ]


# ---------------------------------------------------------------------------
# Template specs — complete AppSpec-compatible JSON
# ---------------------------------------------------------------------------

_TEMPLATES: dict[str, dict] = {

    # ------------------------------------------------------------------
    "todo": {
        "$schema": "guru-spec-v1",
        "project": {
            "name": "Todo App",
            "description": "Task management with categories and priorities",
            "category": "productivity",
        },
        "entities": [
            {
                "name": "Task",
                "table": "tasks",
                "fields": [
                    {"name": "id",          "type": "uuid",      "primary": True},
                    {"name": "title",       "type": "string",    "required": True,  "maxLength": 255},
                    {"name": "description", "type": "text",      "required": False},
                    {"name": "status",      "type": "enum",      "values": ["todo", "in_progress", "done"],    "default": "todo"},
                    {"name": "priority",    "type": "enum",      "values": ["low", "medium", "high"],          "default": "medium"},
                    {"name": "due_date",    "type": "timestamp", "required": False},
                    {"name": "category_id", "type": "uuid",      "reference": "Category.id", "required": False},
                    {"name": "created_at",  "type": "timestamp", "default": "now()"},
                    {"name": "updated_at",  "type": "timestamp", "default": "now()"},
                ],
            },
            {
                "name": "Category",
                "table": "categories",
                "fields": [
                    {"name": "id",         "type": "uuid",   "primary": True},
                    {"name": "name",       "type": "string", "required": True, "maxLength": 100},
                    {"name": "color",      "type": "string", "required": False, "maxLength": 7},
                    {"name": "created_at", "type": "timestamp", "default": "now()"},
                    {"name": "updated_at", "type": "timestamp", "default": "now()"},
                ],
            },
        ],
        "screens": [
            {
                "name": "Dashboard",
                "route": "/",
                "type": "dashboard",
                "widgets": [
                    {"type": "stat_card", "label": "Total Tasks",       "query": "count(tasks)"},
                    {"type": "stat_card", "label": "Completed",         "query": "count(tasks where status=done)"},
                    {"type": "stat_card", "label": "High Priority",     "query": "count(tasks where priority=high and status!=done)"},
                    {"type": "chart",     "label": "Tasks by Status",   "chartType": "donut",   "groupBy": "status"},
                    {"type": "list",      "label": "Upcoming Due Dates","entity": "Task", "sortBy": "due_date", "limit": 5},
                ],
            },
            {
                "name": "TaskList",
                "route": "/tasks",
                "type": "list",
                "entity": "Task",
                "features": ["search", "filter_by_status", "filter_by_priority", "filter_by_category", "sort_by_due_date"],
                "actions": ["create", "edit", "delete", "change_status"],
            },
            {
                "name": "TaskForm",
                "route": "/tasks/new",
                "type": "form",
                "entity": "Task",
                "fields": ["title", "description", "status", "priority", "due_date", "category_id"],
            },
            {
                "name": "CategoryList",
                "route": "/categories",
                "type": "list",
                "entity": "Category",
                "actions": ["create", "edit", "delete"],
            },
        ],
        "api": {
            "prefix": "/api",
            "endpoints": [
                {"method": "GET",    "path": "/tasks",           "handler": "ListTasks",        "entity": "Task",     "features": ["pagination", "search", "filter"]},
                {"method": "GET",    "path": "/tasks/:id",        "handler": "GetTask",          "entity": "Task"},
                {"method": "POST",   "path": "/tasks",            "handler": "CreateTask",       "entity": "Task"},
                {"method": "PUT",    "path": "/tasks/:id",        "handler": "UpdateTask",       "entity": "Task"},
                {"method": "DELETE", "path": "/tasks/:id",        "handler": "DeleteTask",       "entity": "Task"},
                {"method": "GET",    "path": "/categories",       "handler": "ListCategories",   "entity": "Category"},
                {"method": "POST",   "path": "/categories",       "handler": "CreateCategory",   "entity": "Category"},
                {"method": "PUT",    "path": "/categories/:id",   "handler": "UpdateCategory",   "entity": "Category"},
                {"method": "DELETE", "path": "/categories/:id",   "handler": "DeleteCategory",   "entity": "Category"},
            ],
        },
        "auth": {"enabled": False},
        "version": 1,
    },

    # ------------------------------------------------------------------
    "blog": {
        "$schema": "guru-spec-v1",
        "project": {
            "name": "Blog Platform",
            "description": "Articles with categories and comments",
            "category": "cms",
        },
        "entities": [
            {
                "name": "Post",
                "table": "posts",
                "fields": [
                    {"name": "id",           "type": "uuid",      "primary": True},
                    {"name": "title",        "type": "string",    "required": True,  "maxLength": 255},
                    {"name": "slug",         "type": "string",    "required": True,  "maxLength": 255},
                    {"name": "content",      "type": "text",      "required": True},
                    {"name": "excerpt",      "type": "text",      "required": False},
                    {"name": "status",       "type": "enum",      "values": ["draft", "published", "archived"], "default": "draft"},
                    {"name": "cover_image",  "type": "string",    "required": False},
                    {"name": "category_id",  "type": "uuid",      "reference": "Category.id", "required": False},
                    {"name": "published_at", "type": "timestamp", "required": False},
                    {"name": "created_at",   "type": "timestamp", "default": "now()"},
                    {"name": "updated_at",   "type": "timestamp", "default": "now()"},
                ],
            },
            {
                "name": "Category",
                "table": "categories",
                "fields": [
                    {"name": "id",          "type": "uuid",   "primary": True},
                    {"name": "name",        "type": "string", "required": True, "maxLength": 100},
                    {"name": "slug",        "type": "string", "required": True, "maxLength": 100},
                    {"name": "description", "type": "text",   "required": False},
                    {"name": "created_at",  "type": "timestamp", "default": "now()"},
                    {"name": "updated_at",  "type": "timestamp", "default": "now()"},
                ],
            },
            {
                "name": "Comment",
                "table": "comments",
                "fields": [
                    {"name": "id",           "type": "uuid",   "primary": True},
                    {"name": "post_id",      "type": "uuid",   "reference": "Post.id", "required": True},
                    {"name": "author_name",  "type": "string", "required": True,  "maxLength": 100},
                    {"name": "author_email", "type": "string", "required": True,  "maxLength": 255},
                    {"name": "content",      "type": "text",   "required": True},
                    {"name": "status",       "type": "enum",   "values": ["pending", "approved", "rejected"], "default": "pending"},
                    {"name": "created_at",   "type": "timestamp", "default": "now()"},
                    {"name": "updated_at",   "type": "timestamp", "default": "now()"},
                ],
            },
        ],
        "screens": [
            {
                "name": "Dashboard",
                "route": "/",
                "type": "dashboard",
                "widgets": [
                    {"type": "stat_card", "label": "Total Posts",       "query": "count(posts)"},
                    {"type": "stat_card", "label": "Published",         "query": "count(posts where status=published)"},
                    {"type": "stat_card", "label": "Pending Comments",  "query": "count(comments where status=pending)"},
                    {"type": "list",      "label": "Recent Posts",      "entity": "Post", "sortBy": "created_at", "limit": 5},
                ],
            },
            {
                "name": "PostList",
                "route": "/posts",
                "type": "list",
                "entity": "Post",
                "features": ["search", "filter_by_status", "filter_by_category"],
                "actions": ["create", "edit", "delete", "publish"],
            },
            {
                "name": "PostEditor",
                "route": "/posts/new",
                "type": "form",
                "entity": "Post",
                "fields": ["title", "slug", "content", "excerpt", "status", "cover_image", "category_id"],
            },
            {
                "name": "CommentModeration",
                "route": "/comments",
                "type": "list",
                "entity": "Comment",
                "features": ["filter_by_status", "filter_by_post"],
                "actions": ["approve", "reject", "delete"],
            },
        ],
        "api": {
            "prefix": "/api",
            "endpoints": [
                {"method": "GET",    "path": "/posts",                  "handler": "ListPosts",           "entity": "Post",     "features": ["pagination", "search", "filter"]},
                {"method": "GET",    "path": "/posts/:id",               "handler": "GetPost",             "entity": "Post"},
                {"method": "POST",   "path": "/posts",                   "handler": "CreatePost",          "entity": "Post"},
                {"method": "PUT",    "path": "/posts/:id",               "handler": "UpdatePost",          "entity": "Post"},
                {"method": "DELETE", "path": "/posts/:id",               "handler": "DeletePost",          "entity": "Post"},
                {"method": "GET",    "path": "/categories",              "handler": "ListCategories",      "entity": "Category"},
                {"method": "POST",   "path": "/categories",              "handler": "CreateCategory",      "entity": "Category"},
                {"method": "PUT",    "path": "/categories/:id",          "handler": "UpdateCategory",      "entity": "Category"},
                {"method": "GET",    "path": "/posts/:id/comments",      "handler": "ListComments",        "entity": "Comment"},
                {"method": "POST",   "path": "/posts/:id/comments",      "handler": "CreateComment",       "entity": "Comment"},
                {"method": "PATCH",  "path": "/comments/:id/status",     "handler": "UpdateCommentStatus", "entity": "Comment"},
                {"method": "DELETE", "path": "/comments/:id",            "handler": "DeleteComment",       "entity": "Comment"},
            ],
        },
        "auth": {"enabled": False},
        "version": 1,
    },

    # ------------------------------------------------------------------
    "crm": {
        "$schema": "guru-spec-v1",
        "project": {
            "name": "CRM",
            "description": "Customer relationship management with contacts, companies, and deals",
            "category": "business",
        },
        "entities": [
            {
                "name": "Contact",
                "table": "contacts",
                "fields": [
                    {"name": "id",         "type": "uuid",   "primary": True},
                    {"name": "first_name", "type": "string", "required": True,  "maxLength": 100},
                    {"name": "last_name",  "type": "string", "required": True,  "maxLength": 100},
                    {"name": "email",      "type": "string", "required": True,  "maxLength": 255},
                    {"name": "phone",      "type": "string", "required": False, "maxLength": 50},
                    {"name": "company_id", "type": "uuid",   "reference": "Company.id", "required": False},
                    {"name": "status",     "type": "enum",   "values": ["lead", "prospect", "customer", "inactive"], "default": "lead"},
                    {"name": "notes",      "type": "text",   "required": False},
                    {"name": "created_at", "type": "timestamp", "default": "now()"},
                    {"name": "updated_at", "type": "timestamp", "default": "now()"},
                ],
            },
            {
                "name": "Company",
                "table": "companies",
                "fields": [
                    {"name": "id",         "type": "uuid",   "primary": True},
                    {"name": "name",       "type": "string", "required": True, "maxLength": 255},
                    {"name": "industry",   "type": "string", "required": False, "maxLength": 100},
                    {"name": "website",    "type": "string", "required": False, "maxLength": 255},
                    {"name": "size",       "type": "enum",   "values": ["1-10", "11-50", "51-200", "201-1000", "1000+"], "required": False},
                    {"name": "notes",      "type": "text",   "required": False},
                    {"name": "created_at", "type": "timestamp", "default": "now()"},
                    {"name": "updated_at", "type": "timestamp", "default": "now()"},
                ],
            },
            {
                "name": "Deal",
                "table": "deals",
                "fields": [
                    {"name": "id",          "type": "uuid",    "primary": True},
                    {"name": "title",       "type": "string",  "required": True, "maxLength": 255},
                    {"name": "value",       "type": "decimal", "required": False},
                    {"name": "stage",       "type": "enum",    "values": ["prospecting", "qualification", "proposal", "negotiation", "closed_won", "closed_lost"], "default": "prospecting"},
                    {"name": "contact_id",  "type": "uuid",    "reference": "Contact.id",  "required": False},
                    {"name": "company_id",  "type": "uuid",    "reference": "Company.id",  "required": False},
                    {"name": "close_date",  "type": "timestamp", "required": False},
                    {"name": "notes",       "type": "text",    "required": False},
                    {"name": "created_at",  "type": "timestamp", "default": "now()"},
                    {"name": "updated_at",  "type": "timestamp", "default": "now()"},
                ],
            },
        ],
        "screens": [
            {
                "name": "Dashboard",
                "route": "/",
                "type": "dashboard",
                "widgets": [
                    {"type": "stat_card", "label": "Total Contacts",    "query": "count(contacts)"},
                    {"type": "stat_card", "label": "Active Deals",      "query": "count(deals where stage NOT IN (closed_won, closed_lost))"},
                    {"type": "stat_card", "label": "Pipeline Value",    "query": "sum(deals.value where stage NOT IN (closed_won, closed_lost))"},
                    {"type": "chart",     "label": "Deals by Stage",    "chartType": "funnel", "groupBy": "stage"},
                ],
            },
            {
                "name": "ContactList",
                "route": "/contacts",
                "type": "list",
                "entity": "Contact",
                "features": ["search", "filter_by_status", "filter_by_company"],
                "actions": ["create", "edit", "delete"],
            },
            {
                "name": "ContactDetail",
                "route": "/contacts/:id",
                "type": "detail",
                "entity": "Contact",
                "includes": ["deals"],
            },
            {
                "name": "DealBoard",
                "route": "/deals",
                "type": "kanban",
                "entity": "Deal",
                "groupBy": "stage",
                "actions": ["create", "edit", "delete", "change_stage"],
            },
            {
                "name": "CompanyList",
                "route": "/companies",
                "type": "list",
                "entity": "Company",
                "features": ["search", "filter_by_industry"],
                "actions": ["create", "edit", "delete"],
            },
        ],
        "api": {
            "prefix": "/api",
            "endpoints": [
                {"method": "GET",    "path": "/contacts",        "handler": "ListContacts",   "entity": "Contact", "features": ["pagination", "search", "filter"]},
                {"method": "GET",    "path": "/contacts/:id",     "handler": "GetContact",     "entity": "Contact"},
                {"method": "POST",   "path": "/contacts",         "handler": "CreateContact",  "entity": "Contact"},
                {"method": "PUT",    "path": "/contacts/:id",     "handler": "UpdateContact",  "entity": "Contact"},
                {"method": "DELETE", "path": "/contacts/:id",     "handler": "DeleteContact",  "entity": "Contact"},
                {"method": "GET",    "path": "/companies",        "handler": "ListCompanies",  "entity": "Company", "features": ["pagination", "search"]},
                {"method": "POST",   "path": "/companies",        "handler": "CreateCompany",  "entity": "Company"},
                {"method": "PUT",    "path": "/companies/:id",    "handler": "UpdateCompany",  "entity": "Company"},
                {"method": "DELETE", "path": "/companies/:id",    "handler": "DeleteCompany",  "entity": "Company"},
                {"method": "GET",    "path": "/deals",            "handler": "ListDeals",      "entity": "Deal",    "features": ["pagination", "filter"]},
                {"method": "POST",   "path": "/deals",            "handler": "CreateDeal",     "entity": "Deal"},
                {"method": "PUT",    "path": "/deals/:id",        "handler": "UpdateDeal",     "entity": "Deal"},
                {"method": "DELETE", "path": "/deals/:id",        "handler": "DeleteDeal",     "entity": "Deal"},
            ],
        },
        "auth": {"enabled": False},
        "version": 1,
    },

    # ------------------------------------------------------------------
    "ecommerce": {
        "$schema": "guru-spec-v1",
        "project": {
            "name": "E-Commerce Store",
            "description": "Product catalog with orders and inventory management",
            "category": "ecommerce",
        },
        "entities": [
            {
                "name": "Product",
                "table": "products",
                "fields": [
                    {"name": "id",          "type": "uuid",    "primary": True},
                    {"name": "name",        "type": "string",  "required": True, "maxLength": 255},
                    {"name": "slug",        "type": "string",  "required": True, "maxLength": 255},
                    {"name": "description", "type": "text",    "required": False},
                    {"name": "price",       "type": "decimal", "required": True},
                    {"name": "stock",       "type": "integer", "default": 0},
                    {"name": "sku",         "type": "string",  "required": False, "maxLength": 100},
                    {"name": "status",      "type": "enum",    "values": ["active", "inactive", "out_of_stock"], "default": "active"},
                    {"name": "category_id", "type": "uuid",    "reference": "Category.id", "required": False},
                    {"name": "created_at",  "type": "timestamp", "default": "now()"},
                    {"name": "updated_at",  "type": "timestamp", "default": "now()"},
                ],
            },
            {
                "name": "Category",
                "table": "categories",
                "fields": [
                    {"name": "id",         "type": "uuid",   "primary": True},
                    {"name": "name",       "type": "string", "required": True, "maxLength": 100},
                    {"name": "slug",       "type": "string", "required": True, "maxLength": 100},
                    {"name": "parent_id",  "type": "uuid",   "reference": "Category.id", "required": False},
                    {"name": "created_at", "type": "timestamp", "default": "now()"},
                    {"name": "updated_at", "type": "timestamp", "default": "now()"},
                ],
            },
            {
                "name": "Order",
                "table": "orders",
                "fields": [
                    {"name": "id",               "type": "uuid",    "primary": True},
                    {"name": "customer_name",    "type": "string",  "required": True, "maxLength": 255},
                    {"name": "customer_email",   "type": "string",  "required": True, "maxLength": 255},
                    {"name": "status",           "type": "enum",    "values": ["pending", "processing", "shipped", "delivered", "cancelled"], "default": "pending"},
                    {"name": "total_amount",     "type": "decimal", "required": True},
                    {"name": "shipping_address", "type": "text",    "required": False},
                    {"name": "notes",            "type": "text",    "required": False},
                    {"name": "created_at",       "type": "timestamp", "default": "now()"},
                    {"name": "updated_at",       "type": "timestamp", "default": "now()"},
                ],
            },
            {
                "name": "OrderItem",
                "table": "order_items",
                "fields": [
                    {"name": "id",         "type": "uuid",    "primary": True},
                    {"name": "order_id",   "type": "uuid",    "reference": "Order.id",   "required": True},
                    {"name": "product_id", "type": "uuid",    "reference": "Product.id", "required": True},
                    {"name": "quantity",   "type": "integer", "required": True},
                    {"name": "unit_price", "type": "decimal", "required": True},
                    {"name": "created_at", "type": "timestamp", "default": "now()"},
                ],
            },
        ],
        "screens": [
            {
                "name": "Dashboard",
                "route": "/",
                "type": "dashboard",
                "widgets": [
                    {"type": "stat_card", "label": "Total Products",  "query": "count(products where status=active)"},
                    {"type": "stat_card", "label": "Pending Orders",  "query": "count(orders where status=pending)"},
                    {"type": "stat_card", "label": "Revenue (30d)",   "query": "sum(orders.total_amount where created_at>=30d_ago)"},
                    {"type": "chart",     "label": "Orders by Status","chartType": "bar", "groupBy": "status"},
                ],
            },
            {
                "name": "ProductList",
                "route": "/products",
                "type": "list",
                "entity": "Product",
                "features": ["search", "filter_by_category", "filter_by_status"],
                "actions": ["create", "edit", "delete"],
            },
            {
                "name": "ProductForm",
                "route": "/products/new",
                "type": "form",
                "entity": "Product",
                "fields": ["name", "slug", "description", "price", "stock", "sku", "status", "category_id"],
            },
            {
                "name": "OrderList",
                "route": "/orders",
                "type": "list",
                "entity": "Order",
                "features": ["search", "filter_by_status", "sort_by_created_at"],
                "actions": ["view", "update_status", "delete"],
            },
            {
                "name": "OrderDetail",
                "route": "/orders/:id",
                "type": "detail",
                "entity": "Order",
                "includes": ["order_items"],
            },
        ],
        "api": {
            "prefix": "/api",
            "endpoints": [
                {"method": "GET",    "path": "/products",            "handler": "ListProducts",       "entity": "Product",   "features": ["pagination", "search", "filter"]},
                {"method": "GET",    "path": "/products/:id",         "handler": "GetProduct",         "entity": "Product"},
                {"method": "POST",   "path": "/products",             "handler": "CreateProduct",      "entity": "Product"},
                {"method": "PUT",    "path": "/products/:id",         "handler": "UpdateProduct",      "entity": "Product"},
                {"method": "DELETE", "path": "/products/:id",         "handler": "DeleteProduct",      "entity": "Product"},
                {"method": "GET",    "path": "/categories",           "handler": "ListCategories",     "entity": "Category"},
                {"method": "POST",   "path": "/categories",           "handler": "CreateCategory",     "entity": "Category"},
                {"method": "PUT",    "path": "/categories/:id",       "handler": "UpdateCategory",     "entity": "Category"},
                {"method": "GET",    "path": "/orders",               "handler": "ListOrders",         "entity": "Order",     "features": ["pagination", "filter"]},
                {"method": "GET",    "path": "/orders/:id",            "handler": "GetOrder",           "entity": "Order"},
                {"method": "POST",   "path": "/orders",               "handler": "CreateOrder",        "entity": "Order"},
                {"method": "PATCH",  "path": "/orders/:id/status",    "handler": "UpdateOrderStatus",  "entity": "Order"},
                {"method": "DELETE", "path": "/orders/:id",            "handler": "DeleteOrder",        "entity": "Order"},
            ],
        },
        "auth": {"enabled": False},
        "version": 1,
    },
}
