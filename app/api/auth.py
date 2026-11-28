"""Authentication and session management endpoints."""

from sanic import Blueprint, response
from sanic.request import Request
from sanic.response import json
from app.database.db import db
from app.auth.utils import verify_password
import secrets

auth_bp = Blueprint("auth", url_prefix="/api/auth")


@auth_bp.post("/register")
async def register(request: Request):
    """Public sign-up is turned off. Accounts are made with create_admin.py."""
    return json(
        {"success": False, "error": "Registration is disabled"},
        status=403,
    )


@auth_bp.post("/login")
async def login(request: Request):
    """Login with username/password."""
    try:
        data = request.json
        username = data.get("username")
        password = data.get("password")
        
        if not username or not password:
            return json(
                {"success": False, "error": "Username and password are required"},
                status=400
            )
        
        # Get user
        user = await db.get_user(username)
        if not user:
            return json(
                {"success": False, "error": "Invalid username or password"},
                status=401
            )
        
        # Verify password
        if not verify_password(password, user.password_hash):
            return json(
                {"success": False, "error": "Invalid username or password"},
                status=401
            )
        
        # Create session token (simplified - we'll use Basic Auth for now)
        # In production, you'd create a proper session/JWT here
        session_token = secrets.token_urlsafe(32)
        
        return json({
            "success": True,
            "user": {
                "id": user.id,
                "username": user.username,
                "email": user.email,
                "role": user.role,
            },
            "credentials": f"{username}:{password}",  # For Basic Auth
            "message": "Login successful"
        })
        
    except Exception as e:
        return json(
            {"success": False, "error": str(e)},
            status=500
        )


@auth_bp.get("/me")
async def get_current_user(request: Request):
    """Get current user info from Basic Auth."""
    try:
        from app.auth.utils import parse_basic_auth
        
        auth_header = request.headers.get("Authorization")
        if not auth_header:
            return json(
                {"success": False, "error": "Not authenticated"},
                status=401
            )
        
        username, password = parse_basic_auth(auth_header)
        if not username:
            return json(
                {"success": False, "error": "Invalid authentication"},
                status=401
            )
        
        user = await db.get_user(username)
        if not user or not verify_password(password, user.password_hash):
            return json(
                {"success": False, "error": "Invalid credentials"},
                status=401
            )
        
        return json({
            "success": True,
            "user": {
                "id": user.id,
                "username": user.username,
                "email": user.email,
                "role": user.role,
            }
        })
        
    except Exception as e:
        return json(
            {"success": False, "error": str(e)},
            status=500
        )


@auth_bp.post("/logout")
async def logout(request: Request):
    """Logout (client-side will clear credentials)."""
    return json({
        "success": True,
        "message": "Logged out successfully"
    })

