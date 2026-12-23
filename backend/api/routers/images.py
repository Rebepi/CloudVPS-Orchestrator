import os
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session
from ..models.base import get_db
from ..models.entities import Image, Instance, User
from ..security.auth import get_current_user, require_role, record_audit
from ..schemas.api_schemas import ImageResponse

router = APIRouter(prefix="/images", tags=["Images"])

class ImageCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    distro: str = Field(min_length=2, max_length=50)
    version: str = Field(min_length=1, max_length=50)
    architecture: str = Field(default="x86_64")
    file_path: str = Field(min_length=5, max_length=255)
    min_disk_bytes: int = Field(ge=5 * 1024 * 1024 * 1024)
    checksum: str | None = None

@router.get("", response_model=list[ImageResponse])
def list_images(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return db.query(Image).filter(Image.is_active == True).all()

@router.get("/{image_id}", response_model=ImageResponse)
def get_image(image_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    img = db.query(Image).filter(Image.id == image_id).first()
    if not img:
        raise HTTPException(status_code=404, detail="Image not found")
    return img

@router.post("", response_model=ImageResponse, status_code=status.HTTP_201_CREATED)
def register_image(req: ImageCreateRequest, current_user: User = Depends(require_role(["admin"])), db: Session = Depends(get_db)):
    img = Image(
        name=req.name,
        distro=req.distro,
        version=req.version,
        architecture=req.architecture,
        file_path=req.file_path,
        min_disk_bytes=req.min_disk_bytes,
        checksum=req.checksum,
        status="available",
        is_active=True
    )
    db.add(img)
    db.commit()
    db.refresh(img)
    record_audit(db, current_user.id, "image.register", "image", str(img.id), {"name": req.name})
    return img

@router.delete("/{image_id}")
def delete_image(image_id: int, current_user: User = Depends(require_role(["admin"])), db: Session = Depends(get_db)):
    img = db.query(Image).filter(Image.id == image_id).first()
    if not img:
        raise HTTPException(status_code=404, detail="Image not found")

    in_use = db.query(Instance).filter(Instance.image_id == image_id, Instance.status != "deleted").first()
    if in_use:
        raise HTTPException(status_code=400, detail="Cannot delete image: active VM instances depend on this backing image")

    img.is_active = False
    db.commit()
    record_audit(db, current_user.id, "image.deactivate", "image", str(image_id))
    return {"status": "deactivated", "id": image_id}