import React from 'react';
import { Edit2, Trash2 } from 'lucide-react';
import { Produce, User } from '../../types';

function getLocalDateString(): string {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  return local.toISOString().split('T')[0];
}

export function ProduceView({
  user,
  myProduce,
  loading,
  onSubmit,
  onEdit,
  onDelete,
}: {
  user: User;
  myProduce: Produce[];
  loading: boolean;
  onSubmit: (e: React.FormEvent<HTMLFormElement>) => void;
  onEdit: (p: Produce) => void;
  onDelete: (id: string) => void;
}) {
  return (
    <section className="grid2">
      <div className="card">
        <h3>Add Produce Listing</h3>
        <p className="muted">Publish crop availability for verified buyers and FPOs.</p>
        <form onSubmit={onSubmit}>
          <div className="formgrid">
            <div className="field">
              <label>Crop Name</label>
              <select name="crop">
                <option value="Tomato">Tomato</option>
                <option value="Onion">Onion</option>
                <option value="Potato">Potato</option>
                <option value="Carrot">Carrot</option>
                <option value="Cabbage">Cabbage</option>
              </select>
            </div>
            <div className="field">
              <label>Quantity (kg)</label>
              <input name="qty" type="number" step="any" min="0.01" defaultValue="500" required />
            </div>
            <div className="field">
              <label>Expected Harvest Date</label>
              <input name="harvest" type="date" defaultValue={getLocalDateString()} required />
            </div>
            <div className="field">
              <label>Farming Location</label>
              <input name="loc" type="text" defaultValue={user.location || 'Karnataka'} required />
            </div>
            <div className="field">
              <label>Quality Grade</label>
              <select name="qual">
                <option value="Grade A">Grade A (Premium)</option>
                <option value="Grade B">Grade B (Standard)</option>
              </select>
            </div>
            <div className="field">
              <label>Expected Price (₹/kg)</label>
              <input name="price" type="number" step="any" min="0.01" defaultValue="30" required />
            </div>
          </div>
          <button className="btn" style={{ marginTop: 16 }} type="submit" disabled={loading}>
            {loading ? 'Adding...' : 'List Produce'}
          </button>
        </form>
      </div>

      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3>My Produce Listings</h3>
          <span className="muted">{myProduce.length} listings</span>
        </div>

        {myProduce.length === 0 ? (
          <p className="muted" style={{ marginTop: 20 }}>No produce listings yet. Use the form to list your harvest.</p>
        ) : (
          <div className="tablewrap" style={{ marginTop: 12 }}>
            <table className="table">
              <thead>
                <tr>
                  <th>Crop</th>
                  <th>Quantity</th>
                  <th>Grade</th>
                  <th>Price</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {myProduce.map(p => (
                  <tr key={p.id}>
                    <td><b>{p.crop}</b><br /><span className="muted">{p.location}</span></td>
                    <td>{p.quantity} kg</td>
                    <td>{p.qualityGrade}</td>
                    <td>₹{p.expectedPrice}/kg</td>
                    <td>
                      <span className={`badge ${p.status === 'AVAILABLE' ? 'green' : p.status === 'SOLD' ? 'red' : 'orange'}`}>
                        {p.status}
                      </span>
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          className="btn light"
                          style={{ padding: '4px 8px', fontSize: 11 }}
                          onClick={() => onEdit(p)}
                        >
                          <Edit2 size={12} /> Edit
                        </button>
                        <button
                          type="button"
                          className="btn light"
                          aria-label={`Delete ${p.crop} listing`}
                          style={{ padding: '4px 8px', fontSize: 11, color: '#ba3d2d', borderColor: '#ffccc7' }}
                          onClick={() => onDelete(p.id)}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
