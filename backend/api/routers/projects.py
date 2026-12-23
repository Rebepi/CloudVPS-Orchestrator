from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from ..models.base import get_db
from ..models.entities import Project, ProjectMembership, User, utcnow
from ..security.auth import get_current_user, record_audit
from ..schemas.api_schemas import ProjectCreateRequest, ProjectResponse, ProjectMemberAddRequest

router = APIRouter(prefix="/projects", tags=["Projects"])

@router.get("", response_model=list[ProjectResponse])
def list_projects(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if current_user.role in ("admin", "operator"):
        return db.query(Project).all()
    user_memberships = db.query(ProjectMembership.project_id).filter(ProjectMembership.user_id == current_user.id).all()
    project_ids = [m[0] for m in user_memberships]
    return db.query(Project).filter((Project.owner_id == current_user.id) | (Project.id.in_(project_ids))).all()

@router.post("", response_model=ProjectResponse, status_code=status.HTTP_201_CREATED)
def create_project(req: ProjectCreateRequest, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    proj = Project(
        name=req.name.strip(),
        description=req.description,
        owner_id=current_user.id
    )
    db.add(proj)
    db.flush()

    membership = ProjectMembership(
        project_id=proj.id,
        user_id=current_user.id,
        role="owner"
    )
    db.add(membership)
    db.commit()
    db.refresh(proj)

    record_audit(db, current_user.id, "project.create", "project", str(proj.id), {"name": req.name})
    return proj

@router.get("/{project_id}", response_model=ProjectResponse)
def get_project(project_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    proj = db.query(Project).filter(Project.id == project_id).first()
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found")

    if current_user.role not in ("admin", "operator") and proj.owner_id != current_user.id:
        member = db.query(ProjectMembership).filter(ProjectMembership.project_id == project_id, ProjectMembership.user_id == current_user.id).first()
        if not member:
            raise HTTPException(status_code=403, detail="Access denied")

    return proj

@router.post("/{project_id}/members")
def add_project_member(project_id: int, req: ProjectMemberAddRequest, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    proj = db.query(Project).filter(Project.id == project_id).first()
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found")

    if current_user.role not in ("admin", "operator") and proj.owner_id != current_user.id:
        member = db.query(ProjectMembership).filter(ProjectMembership.project_id == project_id, ProjectMembership.user_id == current_user.id, ProjectMembership.role.in_(["owner", "admin"])).first()
        if not member:
            raise HTTPException(status_code=403, detail="Only project owners and admins can invite members")

    target_user = db.query(User).filter(User.email == req.email.lower().strip()).first()
    if not target_user:
        raise HTTPException(status_code=404, detail="User with this email not found")

    existing = db.query(ProjectMembership).filter(ProjectMembership.project_id == project_id, ProjectMembership.user_id == target_user.id).first()
    if existing:
        existing.role = req.role
    else:
        new_member = ProjectMembership(project_id=project_id, user_id=target_user.id, role=req.role)
        db.add(new_member)

    db.commit()
    record_audit(db, current_user.id, "project.member_add", "project", str(project_id), {"member_id": target_user.id, "role": req.role})
    return {"status": "success", "user_id": target_user.id, "role": req.role}

@router.delete("/{project_id}/members/{user_id}")
def remove_project_member(project_id: int, user_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    proj = db.query(Project).filter(Project.id == project_id).first()
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found")

    if current_user.role not in ("admin", "operator") and proj.owner_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized")

    if proj.owner_id == user_id:
        raise HTTPException(status_code=400, detail="Cannot remove project owner")

    member = db.query(ProjectMembership).filter(ProjectMembership.project_id == project_id, ProjectMembership.user_id == user_id).first()
    if not member:
        raise HTTPException(status_code=404, detail="Member not found")

    db.delete(member)
    db.commit()
    record_audit(db, current_user.id, "project.member_remove", "project", str(project_id), {"member_id": user_id})
    return {"status": "removed", "user_id": user_id}