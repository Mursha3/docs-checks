# Parse a name

```ts
import { parseArgs } from 'node:util';
import { z } from 'zod';

const User = z.object({ name: z.string() });
console.log(User.parse({ name: 'Ada' }).name, parseArgs);
```

The next block has no import. It takes `z` from the block above.

```ts
z.string().emial();
```

# A wrong import

```ts
import { objekt } from 'zod';
```

# Shortened on purpose

```ts
import { z } from 'zod';
z.object({ ... });
```
