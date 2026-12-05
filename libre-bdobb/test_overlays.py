# Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
# SPDX-License-Identifier: AGPL-3.0-only
"""Build overlays require exact upstream inputs and never partially apply a bad set."""
from pathlib import Path
import tempfile,hashlib,json,unittest
from apply_overlays import apply_overlays

class OverlayTest(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup);p=Path(self.tmp.name);self.root=p/'source';self.root.mkdir();self.overlays=p/'overlays';self.overlays.mkdir()
  self.write('a.py',b'old',b'new');self.manifest={'files':[{'path':'a.py','before':self.sha(b'old'),'after':self.sha(b'new')}]};self.save()
 def sha(self,b):return hashlib.sha256(b).hexdigest()
 def save(self):(self.overlays/'manifest.json').write_text(json.dumps(self.manifest))
 def write(self,name,old,new):
  if old is not None:(self.root/name).write_bytes(old)
  (self.overlays/name).write_bytes(new)
 def test_exact_overlay_and_idempotent_second_build(self):
  apply_overlays(self.root,self.overlays);self.assertEqual((self.root/'a.py').read_bytes(),b'new');apply_overlays(self.root,self.overlays)
 def test_different_upstream_source_is_refused(self):
  (self.root/'a.py').write_bytes(b'other')
  with self.assertRaises(ValueError):apply_overlays(self.root,self.overlays)
  self.assertEqual((self.root/'a.py').read_bytes(),b'other')
 def test_bad_second_preimage_leaves_first_file_unchanged(self):
  self.write('b.py',b'wrong',b'fixed');self.manifest['files'].append({'path':'b.py','before':self.sha(b'expected'),'after':self.sha(b'fixed')});self.save()
  with self.assertRaises(ValueError):apply_overlays(self.root,self.overlays)
  self.assertEqual((self.root/'a.py').read_bytes(),b'old')
 def test_tampered_overlay_is_refused(self):
  (self.overlays/'a.py').write_bytes(b'tampered')
  with self.assertRaises(ValueError):apply_overlays(self.root,self.overlays)
 def test_parent_traversal_is_refused(self):
  self.manifest['files'][0]['path']='../outside.py';self.save()
  with self.assertRaises(ValueError):apply_overlays(self.root,self.overlays)
 def test_new_file_requires_absence_or_identical_applied_output(self):
  self.manifest['files'][0]['before']=None;self.save()
  with self.assertRaises(ValueError):apply_overlays(self.root,self.overlays)
  (self.root/'a.py').unlink();apply_overlays(self.root,self.overlays);self.assertEqual((self.root/'a.py').read_bytes(),b'new')

 def test_build_commit_requires_explicit_review_before_repins(self):
  self.manifest['base_commit']='reviewed';self.save()
  with self.assertRaises(ValueError):apply_overlays(self.root,self.overlays,'different')
  self.assertEqual((self.root/'a.py').read_bytes(),b'old')

 def test_noncanonical_alias_cannot_bypass_duplicate_path_check(self):
  self.manifest['files'].append(dict(self.manifest['files'][0],path='./a.py'));self.save()
  with self.assertRaises(ValueError):apply_overlays(self.root,self.overlays)
  self.assertEqual((self.root/'a.py').read_bytes(),b'old')
