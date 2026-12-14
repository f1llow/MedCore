from app.core.security import (
    hash_password,
    verify_password,
    create_access_token,
    decode_access_token
)

password = "TestPassword123!"

hashed = hash_password(password)

print("Пароль захеширован:", hashed != password)
print("Проверка пароля:", verify_password(password, hashed))

token = create_access_token("1")

print("JWT создан:", bool(token))

decoded = decode_access_token(token)

print("JWT проверен:", decoded["sub"] == "1")