# Logos & História

Portal editorial de teologia e história, com API Django REST e interface React.

## Desenvolvimento

### Backend

```powershell
cd backend
python -m venv .venv
.venv\Scripts\Activate.ps1
$env:DJANGO_DEBUG = "True"  # só em desenvolvimento local; o padrão é desligado
pip install -r requirements.txt
python manage.py migrate
python manage.py seed_content
python manage.py createsuperuser
python manage.py runserver
```

### Frontend

```powershell
cd frontend
npm install
npm run dev
```

Frontend: `http://localhost:5173`; API/admin: `http://localhost:8000/api/` e `http://localhost:8000/admin/`.

## Produção

Copie `.env.example` para `.env` (o `DJANGO_SECRET_KEY` precisa ter 32 caracteres ou mais; sem ele o backend não inicia), defina segredos, domínios e `DATABASE_URL` PostgreSQL. Rode `docker compose up --build` ou implante os dois serviços separadamente. Antes de ativar anúncios, publique conteúdo original suficiente, revise as páginas institucionais, configure domínio/HTTPS, Search Console, CMP/consentimento e substitua os identificadores de anúncios.

