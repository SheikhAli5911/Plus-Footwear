# Shoe factory hisaab

Is software mein production, sale, bijli (units aur bill), mulazimeen ki tankhwah, doosre kharche, har pair ki laagat aur mahana munafa/nuqsan ka hisaab hota hai.
Yeh mobile aur computer dono par browser mein chalta hai. Har user ka apna username aur password hota hai.

## Files

| File | Kaam |
|---|---|
| `server.js` | Server: login, data save karna, users |
| `public/index.html` | Software ki screen |
| `package.json` | Railway ko batata hai ke kya install karna hai |
| `.gitignore` | Faltu files GitHub par nahi jaatin |

## Railway par lagane ka tareeqa

Railway aur GitHub apni website ke button ke naam waqt ke saath badalte rehte hain. Agar koi naam thora mukhtalif dikhe to us se milta julta button dhoondein.

### 1. GitHub par code daalein
1. github.com par account banayein ya login karein.
2. Upar **+** → **New repository** par jayein. Naam `shoe-factory` rakhein aur **Private** chunein, phir **Create repository** dabayein.
3. **uploading an existing file** wale link par click karein. Zip kholne ke baad `server.js`, `package.json`, `.gitignore`, `README.md` aur `public` folder ko drag karke daal dein.
4. **Commit changes** dabayein.

### 2. Railway par project banayein
1. railway.com par **GitHub se login** karein.
2. **New Project** → **Deploy from GitHub repo** par jayein aur `shoe-factory` repo chunein.
3. Usi project mein **+ New** (ya **Create**) → **Database** → **PostgreSQL** add karein.

### 3. Settings (Variables) lagayein
Apni app wali service (shoe-factory) par click karke **Variables** mein yeh daalein:

| Naam | Value |
|---|---|
| `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` |
| `ADMIN_USER` | aap ka username, jaise `malik` |
| `ADMIN_PASSWORD` | mazboot password, kam az kam 6 harf |
| `ADMIN_NAME` | aap ka naam, jaise `Malik sahib` |

Is ke baad app khud dobara deploy ho jayegi. Pehli dafa chalne par aap ka **owner** account khud ban jayega.

### 4. Link banayein
App service → **Settings** → **Networking** → **Generate Domain** par jayein. Aap ko `kuch-naam.up.railway.app` jaisa link mil jayega. Isay khol kar login kar ke check karein.

### 5. Apna domain lagayein (jaise `myfactory.com`)
1. Domain kharidein, jaise Namecheap, GoDaddy, ya `.pk` ke liye PKNIC se.
2. Railway mein **Settings** → **Networking** → **Custom Domain** mein apna domain likhein. Railway aap ko ek **CNAME** record dega.
3. Domain wali company ki website par **DNS** settings mein woh CNAME record add kar dein.
4. Domain chalne mein kuch minute se kuch ghante tak lag sakte hain. HTTPS (taala) Railway khud laga deta hai.

### 6. Shuru karein
1. Apne domain par owner username aur password se login karein.
2. **Account** tab mein jaa kar har worker/munshi ke liye user banayein:
   - **Staff:** entry kar sakta hai aur badal sakta hai, lekin hata nahi sakta.
   - **Owner:** sab kuch kar sakta hai, users banana aur hataana bhi.
3. Mobile par Chrome mein site kholein, phir **⋮ → Add to Home screen** karein. Is se yeh app ki tarah icon se khulega.

## Hifazat
- Passwords encrypt (scrypt) ho kar save hote hain.
- Ek hi jagah se 10 dafa ghalat password dalne par 15 minute ke liye login band ho jata hai.
- **Account → Backup download karo** se har hafte data ki file nikaal kar mehfooz rakhein.
- `ADMIN_PASSWORD` sirf pehli dafa account banane ke liye istemal hota hai. Baad mein password **Account** tab se badlein.

## Apne computer par test karna (optional)
```
npm install
ADMIN_USER=malik ADMIN_PASSWORD=test123 node server.js
```
Phir browser mein `http://localhost:3000` kholein. `DATABASE_URL` ke baghair data sirf memory mein rehta hai aur server band karne par mit jata hai.
