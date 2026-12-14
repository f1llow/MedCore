from sqlalchemy import text
from app.database.connection import engine

try:
    with engine.connect() as connection:
        result = connection.execute(text("SELECT version()"))
        print("\nПодключение успешно!")
        print(result.scalar())

except Exception as error:
    print("\nОшибка подключения:")
    print(error)